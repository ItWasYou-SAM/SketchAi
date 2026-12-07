// Templates: user-designed components or whole systems, each with any number of full-design variants.
// Every variant runs as its own composite (`tpl:<tid>:<vid>`); a template's variants share one family,
// so the in-node switcher swaps between them like built-in variants. Pure: no React, no storage.
import { registerComposite, unregisterComposite, type SavedComponent, type SavedNode } from './composite';
import { STAGES } from './curriculum';
import { COMPONENTS, FAMILIES, REGISTRY } from './registry';
import { IN_ID, OUT_ID, stageTraffic } from './stageDesign';
import { TEMPLATES, Y_SCALE, materialize } from './templates';
import { LAYER_LABEL, type Category, type ComponentDef, type RunResult } from './types';

export interface TemplateVariant {
  id: string;
  name: string;
  notes?: string;
  nodes: SavedNode[];
  edges: SavedComponent['edges'];
  /** Notes and sections drawn on the canvas; a section has a size and a colour, and its text is its name. */
  annotations?: Annotation[];
  metrics: { label: string; value: string }[];
  updatedAt: number;
}

export interface Template {
  id: string;
  name: string;
  kind: 'component' | 'system';
  category: Category;
  glyph: string;
  description?: string;
  /** stageId when created by clearing a stage on the Learn path. */
  origin?: string;
  createdAt: number;
  updatedAt: number;
  defaultVariant: string;
  variants: TemplateVariant[];
}

export const variantType = (tid: string, vid: string) => `tpl:${tid}:${vid}`;
export const templateFamily = (tid: string) => `tpl:${tid}`;

export type Annotation = { x: number; y: number; text: string; kind?: 'note' | 'section'; w?: number; h?: number; color?: string };

export function parseVariantType(type: string): { tid: string; vid: string } | null {
  const m = /^tpl:([^:]+):(.+)$/.exec(type);
  return m ? { tid: m[1], vid: m[2] } : null;
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const withDefaults = (type: string, params: SavedNode['params'] = {}) => ({ ...(REGISTRY[type]?.defaults ?? {}), ...params });

export function blankVariant(kind: Template['kind'], name: string): TemplateVariant {
  const nodes: SavedNode[] =
    kind === 'component'
      ? [
          { id: IN_ID, type: 'traffic', params: withDefaults('traffic'), x: 0, y: 0 },
          { id: OUT_ID, type: 'stage-out', params: {}, x: 900, y: 0 },
        ]
      : [
          { id: IN_ID, type: 'traffic', params: withDefaults('traffic'), x: 0, y: 0 },
          { id: 'resp', type: 'response', params: withDefaults('response'), x: 900, y: 0 },
        ];
  const edges = [{ id: `e-${IN_ID}-${nodes[1].id}`, source: IN_ID, target: nodes[1].id, sourceHandle: 'out' }];
  return { id: newId('v'), name, nodes, edges, metrics: [], updatedAt: Date.now() };
}

const sourceOf = (v: TemplateVariant) => v.nodes.find((n) => n.id === IN_ID) ?? v.nodes.find((n) => REGISTRY[n.type]?.isSource);

export function toSaved(t: Template, v: TemplateVariant): SavedComponent {
  const src = sourceOf(v);
  const entry = src && v.edges.find((e) => e.source === src.id);
  if (!src || !entry) throw new Error('Connect In to your first part.');
  return {
    id: `${t.id}:${v.id}`,
    type: variantType(t.id, v.id),
    family: templateFamily(t.id),
    name: `${t.name} · ${v.name}`,
    stageId: '',
    category: t.category,
    glyph: t.glyph,
    createdAt: t.createdAt,
    nodes: v.nodes.filter((n) => n.id !== src.id),
    edges: v.edges.filter((e) => e.source !== src.id),
    entry: entry.target,
    metrics: v.metrics,
  };
}

export function referencedTemplates(v: TemplateVariant): Set<string> {
  const out = new Set<string>();
  for (const n of v.nodes) {
    const p = parseVariantType(n.type);
    if (p) out.add(p.tid);
  }
  return out;
}

/** Would saving `v` into template `tid` make that template contain itself (directly or nested)? */
export function wouldCycle(all: Template[], tid: string, v: TemplateVariant): boolean {
  const byId = new Map(all.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const stack = [...referencedTemplates(v)];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === tid) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const w of byId.get(cur)?.variants ?? []) stack.push(...referencedTemplates(w));
  }
  return false;
}

const registered = new Set<string>();

function missingDef(type: string, t: Template, v: TemplateVariant, why: string): ComponentDef {
  return {
    type,
    family: templateFamily(t.id),
    name: `${t.name} · ${v.name}`,
    category: t.category,
    glyph: t.glyph,
    blurb: `Broken: ${why}`,
    model: 'This variant cannot run until the missing part is restored or removed.',
    failureModes: [why],
    sources: [],
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [],
    defaults: {},
    process: () => ({ kind: 'error', reason: 'missing part', retryable: false }),
  };
}

/** Stand-in for a template variant that no longer exists, so canvases and drafts that use it still render. */
function ghostDef(type: string): ComponentDef {
  return {
    type,
    name: 'Missing part (deleted template)',
    category: 'Saved',
    glyph: '?',
    blurb: 'The template variant this part pointed to was deleted. Remove this part or replace it.',
    model: 'Every request that reaches it fails with "missing part".',
    failureModes: ['The template it refers to no longer exists'],
    sources: [],
    inputs: true,
    outputs: [{ id: 'out' }],
    params: [],
    defaults: {},
    process: () => ({ kind: 'error', reason: 'missing part', retryable: false }),
  };
}

function putDef(def: ComponentDef) {
  REGISTRY[def.type] = def;
  const i = COMPONENTS.findIndex((c) => c.type === def.type);
  if (i >= 0) COMPONENTS[i] = def;
  else COMPONENTS.push(def);
}

/**
 * Replace every registered template variant with `all`, dependencies first. Types that were registered
 * before, or that `alsoReferenced` (e.g. unsaved drafts) mention, but no longer exist get a placeholder.
 */
export function registerAll(all: Template[], alsoReferenced: string[] = []): { broken: string[] } {
  const known = new Set([...registered, ...alsoReferenced.filter((t) => parseVariantType(t))]);
  for (const type of registered) {
    unregisterComposite('', type);
    const p = parseVariantType(type);
    if (p) delete FAMILIES[templateFamily(p.tid)];
  }
  registered.clear();
  const byType = new Map<string, { t: Template; v: TemplateVariant }>();
  for (const t of all) for (const v of t.variants) byType.set(variantType(t.id, v.id), { t, v });
  const broken: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();

  const visit = (type: string): boolean => {
    const st = state.get(type);
    if (st === 'done') return !broken.includes(type);
    if (st === 'visiting') return false; // cycle in stored data
    state.set(type, 'visiting');
    const { t, v } = byType.get(type)!;
    let why = '';
    for (const n of v.nodes) {
      if (parseVariantType(n.type)) {
        if (!byType.has(n.type)) why ||= `uses a template variant that no longer exists (${n.type})`;
        else if (!visit(n.type)) why ||= 'contains itself or a broken template';
      } else if (!REGISTRY[n.type]) why ||= `unknown part "${n.type}"`;
    }
    if (!why) {
      try {
        registerComposite(toSaved(t, v));
      } catch (e) {
        why = (e as Error).message;
      }
    }
    if (why) {
      broken.push(type);
      putDef(missingDef(type, t, v, why));
    }
    registered.add(type);
    state.set(type, 'done');
    return !why;
  };

  for (const t of all) FAMILIES[templateFamily(t.id)] = { name: t.name, blurb: t.description ?? `Your ${t.kind === 'system' ? 'system' : 'component'} template with ${t.variants.length} variant${t.variants.length === 1 ? '' : 's'}.` };
  for (const type of byType.keys()) visit(type);
  for (const { v } of byType.values()) for (const n of v.nodes) if (parseVariantType(n.type)) known.add(n.type);
  for (const type of known)
    if (!byType.has(type)) {
      putDef(ghostDef(type));
      registered.add(type);
    }
  return { broken };
}

// ---------------------------------------------------------------- saved numbers

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const msF = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x.toFixed(0)} ms`);
const usdF = (x: number) => (x >= 100 ? `$${x.toFixed(0)}` : x >= 1 ? `$${x.toFixed(2)}` : `$${x.toFixed(3)}`);

/** Headline numbers stored with a variant, from a seeded report (stable, unlike the live window). */
export function metricsOf(r: RunResult): TemplateVariant['metrics'] {
  const out: TemplateVariant['metrics'] = [];
  const miss = r.quality.retrievalFailureRate;
  if (!r.quality.answered && miss !== null && miss !== undefined) out.push({ label: 'retrieval miss', value: pct(miss) });
  else if (r.quality.answered) out.push({ label: 'accuracy', value: pct(r.quality.accuracy ?? 0) });
  out.push({ label: 'p99', value: msF(r.latency.p99) }, { label: '$/1k req', value: usdF(r.costPer1k) }, { label: 'failing', value: pct(r.requests ? (r.counts.error + r.counts.timeout) / r.requests : 0) });
  return out;
}

// ---------------------------------------------------------------- learn-path saves

const stageTemplateId = (stageId: string) => `stage-${stageId}`;

/** Turn a stage save into a component-template variant (`my:*` parts point at their templates). */
function variantFromSaved(sc: SavedComponent, name: string, stageOf: (savedId: string) => string | undefined): TemplateVariant {
  const stage = STAGES.find((s) => s.id === sc.stageId);
  const rewrite = (type: string) => {
    if (!type.startsWith('my:')) return type;
    const id = type.slice(3);
    const st = stageOf(id);
    return st ? variantType(stageTemplateId(st), id) : type;
  };
  return {
    id: sc.id,
    name,
    nodes: [{ id: IN_ID, type: 'traffic', params: stage ? stageTraffic(stage) : withDefaults('traffic'), x: -300, y: 0 }, ...sc.nodes.map((n) => ({ ...n, type: rewrite(n.type) }))],
    edges: [{ id: `e-${IN_ID}-${sc.entry}`, source: IN_ID, target: sc.entry, sourceHandle: 'out' }, ...sc.edges],
    metrics: sc.metrics,
    updatedAt: sc.createdAt,
  };
}

function addStageVariant(all: Template[], sc: SavedComponent, name: string, stageOf: (id: string) => string | undefined): Template[] {
  const tid = stageTemplateId(sc.stageId);
  const v = variantFromSaved(sc, name, stageOf);
  const cur = all.find((t) => t.id === tid);
  if (cur) return all.map((t) => (t === cur ? { ...t, updatedAt: Math.max(t.updatedAt, sc.createdAt), variants: [...t.variants.filter((x) => x.id !== v.id), v] } : t));
  const stage = STAGES.find((s) => s.id === sc.stageId);
  const t: Template = {
    id: tid,
    name: stage?.save.name ?? sc.name,
    kind: 'component',
    category: sc.category,
    glyph: sc.glyph,
    description: stage ? `Built on the Learn path, stage ${stage.n}: ${stage.title}.` : undefined,
    origin: sc.stageId,
    createdAt: sc.createdAt,
    updatedAt: sc.createdAt,
    defaultVariant: v.id,
    variants: [v],
  };
  return [...all, t];
}

/** Copy legacy stage saves into templates: one per stage, one variant per save. */
export function migrateLegacy(saved: SavedComponent[]): Template[] {
  const stageOf = new Map(saved.map((s) => [s.id, s.stageId]));
  let out: Template[] = [];
  for (const sc of [...saved].sort((a, b) => a.createdAt - b.createdAt)) out = addStageVariant(out, sc, sc.name, (id) => stageOf.get(id));
  return out;
}

/** A stage was just cleared and saved: add it as a variant of that stage's template (create if needed). */
export function appendStageVariant(all: Template[], stageId: string, name: string, sc: SavedComponent): Template[] {
  const known = new Map<string, string>();
  for (const t of all) if (t.origin) for (const v of t.variants) known.set(v.id, t.origin);
  return addStageVariant(all, { ...sc, stageId }, name, (id) => known.get(id) ?? (id.includes('-') ? STAGES.find((s) => id.startsWith(`${s.id}-`))?.id : undefined));
}

// ---------------------------------------------------------------- export / import

export function exportTemplates(all: Template[], ids?: string[]): string {
  const byId = new Map(all.map((t) => [t.id, t]));
  const keep = new Set<string>();
  const add = (id: string) => {
    if (keep.has(id) || !byId.has(id)) return;
    keep.add(id);
    for (const v of byId.get(id)!.variants) for (const r of referencedTemplates(v)) add(r);
  };
  for (const id of ids ?? all.map((t) => t.id)) add(id);
  return JSON.stringify({ version: 1, templates: all.filter((t) => keep.has(t.id)) }, null, 2);
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, d: string) => (typeof x === 'string' && x ? x : d);

/** Check the shape of one imported template; fill optional fields. Returns a reason when it cannot be used. */
function cleanTemplate(raw: unknown, i: number, skipped: string[]): Template | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.variants)) {
    skipped.push(`Entry ${i + 1}: not a template (needs an id and a list of variants)`);
    return null;
  }
  const name = str(raw.name, 'Imported template');
  const variants: TemplateVariant[] = [];
  for (const [j, v] of raw.variants.entries()) {
    const ok = isObj(v) && typeof v.id === 'string' && Array.isArray(v.nodes) && Array.isArray(v.edges) && v.nodes.every((n) => isObj(n) && typeof n.id === 'string' && typeof n.type === 'string') && v.edges.every((e) => isObj(e) && typeof e.source === 'string' && typeof e.target === 'string');
    if (!ok) {
      skipped.push(`${name} · variant ${j + 1}: missing or malformed nodes / edges`);
      continue;
    }
    variants.push({
      id: v.id as string,
      name: str(v.name, `v${j + 1}`),
      notes: typeof v.notes === 'string' ? v.notes : undefined,
      nodes: (v.nodes as Record<string, unknown>[]).map((n) => ({ id: n.id as string, type: n.type as string, params: isObj(n.params) ? (n.params as SavedNode['params']) : {}, label: typeof n.label === 'string' ? n.label : undefined, x: Number(n.x) || 0, y: Number(n.y) || 0 })),
      edges: (v.edges as Record<string, unknown>[]).map((e, k) => ({ id: str(e.id, `e${k}`), source: e.source as string, target: e.target as string, sourceHandle: typeof e.sourceHandle === 'string' ? e.sourceHandle : null, ...(typeof e.targetHandle === 'string' ? { targetHandle: e.targetHandle } : {}) })),
      annotations: Array.isArray(v.annotations)
        ? (v.annotations as Record<string, unknown>[]).filter(isObj).map((a): Annotation => {
            const base = { x: Number(a.x) || 0, y: Number(a.y) || 0, text: String(a.text ?? '') };
            if (a.kind !== 'section') return base;
            return { ...base, kind: 'section', w: Math.max(80, Number(a.w) || 400), h: Math.max(60, Number(a.h) || 300), color: typeof a.color === 'string' ? a.color : undefined };
          })
        : undefined,
      metrics: Array.isArray(v.metrics) ? (v.metrics as Record<string, unknown>[]).filter(isObj).map((m) => ({ label: String(m.label ?? ''), value: String(m.value ?? '') })) : [],
      updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : Date.now(),
    });
  }
  if (!variants.length) {
    skipped.push(`${name}: no usable variants`);
    return null;
  }
  return {
    id: raw.id,
    name,
    kind: raw.kind === 'system' ? 'system' : 'component',
    category: (typeof raw.category === 'string' && raw.category in LAYER_LABEL ? raw.category : 'Saved') as Category,
    glyph: str(raw.glyph, name.charAt(0).toUpperCase() || '★'),
    description: typeof raw.description === 'string' ? raw.description : undefined,
    origin: typeof raw.origin === 'string' ? raw.origin : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    defaultVariant: str(raw.defaultVariant, variants[0].id),
    variants,
  };
}

/** Templates read back from storage: keep what is well-formed, drop the rest (never throws). */
export function sanitizeTemplates(raw: unknown): Template[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.map((t, i) => cleanTemplate(t, i, [])).filter((t): t is Template => !!t && !seen.has(t.id) && !!seen.add(t.id));
}

/** Every template type an unsaved draft mentions (so deleted ones get placeholders). */
export function draftRefs(drafts: Record<string, { nodes?: { type?: unknown }[] }>): string[] {
  return Object.values(drafts).flatMap((d) => (Array.isArray(d?.nodes) ? d.nodes.map((n) => String(n?.type ?? '')) : [])).filter((t) => t.startsWith('tpl:'));
}

export function importTemplates(json: string, existing: Template[]): { added: Template[]; skipped: string[] } {
  let data: { version?: number; templates?: unknown[] };
  try {
    data = JSON.parse(json);
  } catch {
    return { added: [], skipped: ['The file is not valid JSON.'] };
  }
  if (!isObj(data) || data.version !== 1 || !Array.isArray(data.templates)) return { added: [], skipped: ['Not an AISD templates file (expected version 1).'] };
  const skipped: string[] = [];
  const incoming = data.templates.map((t, i) => cleanTemplate(t, i, skipped)).filter((t): t is Template => t !== null);
  const taken = new Set(existing.map((t) => t.id));
  // ids become URL segments and `tpl:<tid>:<vid>` types: replace unsafe or clashing ones, and map every
  // old type string to its new one exactly (never by parsing — an old id may itself contain ':')
  const SAFE = /^[A-Za-z0-9_-]+$/;
  const typeMap = new Map<string, string>();
  const renamed = incoming.map((t) => {
    const id = !SAFE.test(t.id) || taken.has(t.id) ? newId('t') : t.id;
    taken.add(id);
    const vids = new Set<string>();
    const variants = t.variants.map((v) => {
      const vid = !SAFE.test(v.id) || vids.has(v.id) ? newId('v') : v.id;
      vids.add(vid);
      typeMap.set(`tpl:${t.id}:${v.id}`, variantType(id, vid));
      return { ...v, id: vid };
    });
    const def = t.variants.findIndex((v) => v.id === t.defaultVariant);
    return { ...t, id, variants, defaultVariant: variants[Math.max(0, def)].id };
  });
  let pending = renamed.map((t) => ({ ...t, origin: undefined, variants: t.variants.map((v) => ({ ...v, nodes: v.nodes.map((n) => ({ ...n, type: typeMap.get(n.type) ?? n.type })) })) }));
  // drop variants with unknown parts until stable (a dropped variant can break one that nests it)
  const known = new Set<string>();
  for (const t of existing) for (const v of t.variants) known.add(variantType(t.id, v.id));
  for (let changed = true; changed; ) {
    changed = false;
    const avail = new Set(known);
    for (const t of pending) for (const v of t.variants) avail.add(variantType(t.id, v.id));
    pending = pending
      .map((t) => ({
        ...t,
        variants: t.variants.filter((v) => {
          const bad = v.nodes.find((n) => (parseVariantType(n.type) ? !avail.has(n.type) : !REGISTRY[n.type]));
          if (bad) {
            skipped.push(`${t.name} · ${v.name}: unknown part "${bad.type}"`);
            changed = true;
          }
          return !bad;
        }),
      }))
      .filter((t) => t.variants.length > 0);
  }
  const added = pending.map((t) => (t.variants.some((v) => v.id === t.defaultVariant) ? t : { ...t, defaultVariant: t.variants[0].id }));
  return { added, skipped };
}

// ---------------------------------------------------------------- starters

/** A built-in Sandbox starter as a variant (its traffic source becomes In). */
export function starterVariant(id: string): TemplateVariant {
  const t = TEMPLATES.find((x) => x.id === id)!;
  const m = materialize(t);
  const src = m.nodes.find((n) => n.type === 'traffic')!.id;
  const rid = (x: string) => (x === src ? IN_ID : x);
  return {
    id: 'starter',
    name: 'v1',
    nodes: m.nodes.map((n) => ({ id: rid(n.id), type: n.type, params: n.params, label: n.label, x: n.position.x, y: n.position.y })),
    edges: m.edges.map((e) => ({ id: e.id, source: rid(e.source), target: rid(e.target), sourceHandle: e.sourceHandle ?? null })),
    annotations: (t.notes ?? []).map((n) => ({ x: n.x, y: n.y * Y_SCALE, text: n.text })),
    metrics: [],
    updatedAt: Date.now(),
  };
}

