import { SRC } from '../catalog';
import type { ComponentDef } from '../types';
import { bump, nodeState, num, spend, str } from '../util';

export const contextManager: ComponentDef = {
  type: 'context-mgr',
  name: 'Context Manager',
  category: 'Prompt',
  glyph: '⧗',
  blurb: 'Decides what conversation history reaches the model: full, sliding window, token-budget truncation, rolling summary, vector memory, or compaction.',
  model:
    'Conversation history grows by (prompt + answer) each turn. "Full" sends it all — cost and latency grow linearly per turn and quadratically per conversation, and the context window eventually overflows. Sliding window/truncation drop old turns: a follow-up that references something older is answered without it (context lost). Summaries keep ~80% of facts (estimate) but cost an extra LLM call when triggered. Vector memory retrieves relevant past facts (~85% recall, estimate) for a fixed token cost. Compaction summarizes the whole history once it crosses a threshold.',
  failureModes: [
    'Full history → context overflow on long chats; cost per turn keeps climbing',
    'Sliding window forgets constraints the user set early ("I said no peanuts")',
    'Summaries drop specifics (numbers, names)',
    'Synchronous summarization spikes latency on the turn that triggers it',
  ],
  sources: [SRC.aisdGuide, SRC.anthropicCaching, SRC.estimate],
  inputs: true,
  outputs: [{ id: 'out' }],
  params: [
    {
      key: 'strategy', label: 'Strategy', kind: 'select',
      options: [
        { value: 'full', label: 'Full history (no management)' },
        { value: 'window', label: 'Sliding window (last K turns)' },
        { value: 'budget', label: 'Token budget truncation' },
        { value: 'summary', label: 'Rolling summary + recent turns' },
        { value: 'memory', label: 'Vector memory (mem0-style) + recent turns' },
        { value: 'compaction', label: 'Compaction at threshold' },
      ],
    },
    { key: 'k', label: 'Recent turns kept (K)', kind: 'number', min: 1, max: 50, step: 1 },
    { key: 'budget', label: 'History token budget / compaction trigger', kind: 'number', min: 500, max: 900000, step: 500, unit: 'tok', log: true },
    { key: 'summaryTokens', label: 'Summary / memory size', kind: 'number', min: 100, max: 8000, step: 50, unit: 'tok' },
    { key: 'async', label: 'Summarize asynchronously (off the request path)', kind: 'toggle' },
    { key: 'longRange', label: 'Follow-ups referencing old turns', kind: 'number', min: 0, max: 100, step: 1, unit: '%', prov: 'estimate', help: 'Share of follow-ups that depend on something said ≥ K turns ago.' },
  ],
  defaults: { strategy: 'window', k: 6, budget: 8000, summaryTokens: 600, async: true, longRange: 20 },
  subtitle: (p) => String(p.strategy) + (p.strategy === 'window' || p.strategy === 'summary' || p.strategy === 'memory' ? ` · K=${p.k}` : ''),
  process(req, node, ctx) {
    const p = node.params;
    const strategy = str(p, 'strategy');
    const K = num(p, 'k');
    const perTurn = req.turn > 0 ? req.historyTokens / req.turn : 0;
    const longRange = req.contextDependent && req.turn > K && ctx.rng.chance(num(p, 'longRange') / 100);
    const before = req.historyTokens;
    const sum = num(p, 'summaryTokens');
    const summarizeCall = (tokens: number) => {
      // Haiku-class summarizer: ~0.4 s + tokens/30k s prefill + summary/150 tok/s; $0.10 / $0.50 per MTok
      const ms = 400 + (tokens / 30000) * 1000 + (sum / 150) * 1000;
      const usd = (tokens * 0.1 + sum * 0.5) / 1e6;
      return { ms, usd };
    };
    switch (strategy) {
      case 'full':
        break;
      case 'window':
        if (req.turn > K) {
          req.historyTokens = Math.round(K * perTurn);
          if (longRange) req.contextLost = true;
        }
        break;
      case 'budget': {
        const B = num(p, 'budget');
        if (req.historyTokens > B) {
          req.historyTokens = B;
          if (longRange || (req.contextDependent && ctx.rng.chance(0.1))) req.contextLost = true;
        }
        break;
      }
      case 'summary':
      case 'compaction': {
        const trigger = strategy === 'summary' ? K * perTurn : num(p, 'budget');
        if (req.turn > K && req.historyTokens > trigger) {
          const kept = strategy === 'summary' ? K * perTurn : Math.min(req.historyTokens, 2 * perTurn);
          const older = req.historyTokens - kept;
          req.historyTokens = Math.round(kept + sum);
          if (longRange && ctx.rng.chance(0.2)) req.contextLost = true; // summary keeps ~80% of facts
          // cost amortized: a resummarization happens every K turns (summary) / each threshold crossing (compaction)
          const st = nodeState(ctx, node.id + ':s', () => new Map<number, number>());
          const lastAt = st.get(req.session) ?? -1;
          if (lastAt < 0 || req.turn - lastAt >= (strategy === 'summary' ? K : Math.max(1, Math.floor(num(p, 'budget') / Math.max(1, perTurn))))) {
            st.set(req.session, req.turn);
            const c = summarizeCall(older + sum);
            bump(ctx, node.id, 'summarization calls');
            if (p.async) spend(req, ctx, node, 0, c.usd);
            else spend(req, ctx, node, c.ms, c.usd);
          }
        }
        break;
      }
      case 'memory': {
        if (req.turn > 0) {
          const kept = Math.min(req.historyTokens, 2 * perTurn);
          req.historyTokens = Math.round(kept + sum);
          spend(req, ctx, node, 35 + ctx.rng.exp(10), (req.promptTokens * 0.02) / 1e6);
          if (longRange && ctx.rng.chance(0.15)) req.contextLost = true;
          // memory extraction runs async after each turn with a small model
          spend(req, ctx, node, 0, (perTurn * 0.1 + 150 * 0.5) / 1e6);
          bump(ctx, node.id, 'memory lookups');
        }
        break;
      }
    }
    if (req.historyTokens < before) bump(ctx, node.id, 'tokens trimmed', before - req.historyTokens);
    if (req.contextLost) bump(ctx, node.id, 'context lost');
    return { kind: 'next' };
  },
};
