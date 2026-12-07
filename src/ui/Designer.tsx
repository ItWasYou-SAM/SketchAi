'use client';
import { REGISTRY } from '../engine/registry';
import { canHost } from '../engine/attach';
import { Background, BackgroundVariant, ConnectionMode, PanOnScrollMode, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge } from '@xyflow/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveSim } from '../engine/live';
import { useHydrateProgress, useProgress } from '../progress';
import { canvasToVariant, fromVariant, toDesign, useStore, type Mode } from '../store';
import { useTemplates } from '../templates';
import { AlignBar, Guides, useAltToPlaceFreely } from './Alignment';
import { copySelection, cutSelection, duplicate, initHistory, pasteText, redo, selectAll, undo } from '../editing';
import { FlowEdge } from './FlowEdge';
import { ControlPill, Crumb, LiveCard } from './Hud';
import { Inspector } from './Inspector';
import { Library } from './Library';
import { LiveNode } from './LiveNode';
import { NoteNode, SectionNode } from './CanvasNotes';
import { Results } from './Results';
import { AppBar } from './TopBar';
import { Stepper } from './Stepper';
import { PartSearch } from './PartSearch';
import { ExportMenu } from './ExportMenu';
import { decodeShare, fromFile, SHARE_KEY } from '../designFile';
import { autosaveSandbox, openSandbox } from '../sandboxSaves';

const nodeTypes = { component: LiveNode, note: NoteNode, section: SectionNode };
const edgeTypes = { flow: FlowEdge };
const TICK_MS = 100;

/** Drives the LiveSim from the store: design edits apply instantly, time advances while playing. */

/** Any side can start or end a line, so check the ends make sense: the part dragged from sends, the one dropped on takes in. */
function canConnect(c: Connection | Edge): boolean {
  if (c.source === c.target) return false;
  const { nodes } = useStore.getState();
  const type = (id: string) => nodes.find((n) => n.id === id && n.type === 'component')?.data.type ?? '';
  const from = REGISTRY[type(c.source)];
  const to = REGISTRY[type(c.target)];
  // tools and prompt caching only plug into a host (an agent or a model), never into the chain
  if (from?.attach || to?.attach) return canHost(type(c.target), type(c.source)) || canHost(type(c.source), type(c.target));
  return !!from?.outputs.length && !!to?.inputs && !from.sidecar && !to.sidecar;
}

function useLiveLoop() {
  const sim = useRef<LiveSim | null>(null);
  const resetToken = useStore((s) => s.resetToken);
  const stepToken = useStore((s) => s.stepToken);
  const seed = useStore((s) => s.seed);

  useEffect(() => {
    const { nodes, edges } = useStore.getState();
    sim.current = new LiveSim(toDesign(nodes, edges), seed);
    useStore.getState().setSnapshot(sim.current.snapshot());
    let lastNodes = nodes;
    let lastEdges = edges;
    const unsub = useStore.subscribe((s) => {
      if (s.nodes !== lastNodes || s.edges !== lastEdges) {
        // ignore pure position/selection changes
        const structural = s.edges !== lastEdges || s.nodes.length !== lastNodes.length || s.nodes.some((n, i) => n.data !== lastNodes[i]?.data || n.id !== lastNodes[i]?.id);
        lastNodes = s.nodes;
        lastEdges = s.edges;
        if (structural) sim.current?.setDesign(toDesign(s.nodes, s.edges));
      }
    });
    let ticks = 0;
    const id = window.setInterval(() => {
      const st = useStore.getState();
      if (!st.playing || !sim.current) return;
      sim.current.tick((TICK_MS / 1000) * st.speed);
      const snap = sim.current.snapshot();
      if (++ticks % 4 === 0) sim.current.sample(snap);
      else snap.nodes = Object.fromEntries(Object.entries(snap.nodes).map(([k, v]) => [k, { ...v, spark: st.snapshot?.nodes[k]?.spark ?? v.spark }]));
      st.setSnapshot(snap);
    }, TICK_MS);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [resetToken, seed]);

  useEffect(() => {
    if (!stepToken || !sim.current) return;
    for (let i = 0; i < 10; i++) sim.current.tick(0.1);
    const snap = sim.current.snapshot();
    sim.current.sample(snap);
    useStore.getState().setSnapshot(snap);
  }, [stepToken]);
}

function Canvas() {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addComponent, select } = useStore();
  const templateId = useStore((s) => s.templateId);
  const stageKey = useStore((s) => `${s.stageId}:${s.resetToken}`);
  const rf = useReactFlow();
  const { screenToFlowPosition, fitView } = rf;
  useEffect(() => {
    // development-only camera handle for scripted recordings
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __aisdRf: unknown }).__aisdRf = rf;
  }, [rf]);

  // frame the design in the room the overlays leave; on wide screens never so small the cards can't be read:
  // a design too wide for that opens at READABLE zoom from its first part, and you pan for the rest
  const paletteOpen = useStore((s) => s.paletteOpen);
  const mode = useStore((s) => s.mode);
  useEffect(() => {
    const fit = async () => {
      const pad = freeArea();
      await fitView({ padding: pad, duration: 0, maxZoom: 1 });
      const card = document.querySelector('.canvas-card')?.getBoundingClientRect();
      if (!card || card.width < 900 || rf.getViewport().zoom >= READABLE) return;
      const b = rf.getNodesBounds(rf.getNodes().filter((n) => n.type === 'component'));
      const top = parseFloat(pad.top), bottom = parseFloat(pad.bottom);
      const y = top + (card.height - top - bottom) / 2 - (b.y + b.height / 2) * READABLE;
      rf.setViewport({ x: parseFloat(pad.left) - b.x * READABLE, y, zoom: READABLE }, { duration: 0 });
    };
    const t = window.setTimeout(fit, 80);
    let r = 0;
    const onResize = () => {
      clearTimeout(r);
      r = window.setTimeout(fit, 200);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(t);
      clearTimeout(r);
      window.removeEventListener('resize', onResize);
    };
  }, [templateId, stageKey, paletteOpen, mode, fitView, rf]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const type = e.dataTransfer.getData('application/aisd');
      if (!type) return;
      addComponent(type, screenToFlowPosition({ x: e.clientX - 120, y: e.clientY - 40 }));
    },
    [addComponent, screenToFlowPosition],
  );

  return (
    <div
      className="canvas"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      onDoubleClick={(e) => {
        // double-click on empty canvas writes a note there
        if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return;
        useStore.getState().addNote(screenToFlowPosition({ x: e.clientX, y: e.clientY - 12 }));
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        connectionMode={ConnectionMode.Loose}
        isValidConnection={canConnect}
        onNodeClick={(_, n) => n.type === 'component' && select(n.id)}
        onPaneClick={() => select(null)}
        panOnScroll
        panOnScrollMode={PanOnScrollMode.Free}
        zoomOnScroll={false}
        zoomOnPinch
        zoomOnDoubleClick={false}
        minZoom={0.15}
        maxZoom={1.8}
        className="dark"
        proOptions={{ hideAttribution: true }}
        deleteKeyCode={['Backspace', 'Delete']}
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        elevateNodesOnSelect={false}
      >
        <Background variant={BackgroundVariant.Lines} gap={24} lineWidth={1} color="var(--grid-line)" />
        <Guides />
      </ReactFlow>
      <AlignBar />
      {nodes.length === 0 && (
        <div className="canvas-empty">
          <h2>Design an AI system</h2>
          <p>Drag components from the palette and connect them left → right.</p>
          <p className="muted">Start with User Traffic, end with Response. It runs live as you build.</p>
        </div>
      )}
    </div>
  );
}

function Hints() {
  const sel = useStore((s) => s.selected);
  return (
    <div className="hints">
      {sel ? 'edit settings live · Delete to remove · Esc to deselect' : 'scroll to pan · pinch to zoom · drag parts in · double-click for a note · Space to pause'}
    </div>
  );
}

function Toast() {
  const error = useStore((s) => s.error);
  if (!error) return null;
  return (
    <div className="toast" onClick={() => useStore.setState({ error: null })}>
      {error}
    </div>
  );
}

/** Opens the design in a share link's #hash, if there is one. Bad links say so and leave the canvas alone. */
async function openFromHash(): Promise<boolean> {
  const code = new URLSearchParams(window.location.hash.slice(1)).get(SHARE_KEY);
  if (!code) return false;
  const text = await decodeShare(code);
  const r = text ? fromFile(text) : null;
  if (!r || !r.ok) {
    useStore.setState({ error: r && !r.ok ? r.error : 'This share link is damaged or incomplete. Ask for it again.' });
    return false;
  }
  useStore.getState().loadDesign(r.design, r.name);
  // it's autosaved from here on, so the link leaves the address: a reload keeps your edits, not the original
  history.replaceState(null, '', window.location.pathname);
  return true;
}

/** Load the requested stage, template variant (or the sandbox) once progress is hydrated, and autosave drafts. */
function useMode(mode: Mode, stageId?: string, variant?: { tid: string; vid: string }) {
  const hydrated = useHydrateProgress();
  const [ready, setReady] = useState(false);
  const tid = variant?.tid;
  const vid = variant?.vid;
  useEffect(() => {
    if (!hydrated) return;
    const s = useStore.getState();
    if (mode === 'stage' && stageId) s.loadStage(stageId);
    else if (mode === 'template' && tid && vid) s.loadVariant(tid, vid);
    else {
      // a share link (/sandbox#d=…) opens its design; else the example you were last on, with your saved edits
      let live = true;
      void openFromHash().then((opened) => {
        if (!live) return;
        const last = useProgress.getState().sandbox.last;
        if (!opened && !(last && openSandbox(last)) && useStore.getState().mode !== 'sandbox') useStore.getState().loadTemplate('rag');
        setReady(true);
      });
      const onHash = () => void openFromHash();
      window.addEventListener('hashchange', onHash);
      return () => {
        live = false;
        window.removeEventListener('hashchange', onHash);
      };
    }
    setReady(true);
  }, [hydrated, mode, stageId, tid, vid]);
  useEffect(() => {
    if (mode !== 'template' || !tid || !vid || !ready) return;
    // a draft exists only while the canvas differs from the saved variant
    let t = 0;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.nodes === prev.nodes && s.edges === prev.edges) return;
      clearTimeout(t);
      t = window.setTimeout(() => {
        const st = useStore.getState();
        if (st.editing?.tid !== tid || st.editing.vid !== vid) return;
        const now = canvasToVariant(st.nodes.map((n) => ({ ...n, selected: false })), st.edges);
        const saved = fromVariant(tid, vid, true);
        if (!saved) return;
        useTemplates.getState().setDraft(tid, vid, JSON.stringify(now) === JSON.stringify(canvasToVariant(saved.nodes, saved.edges)) ? null : now);
      }, 400);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, [mode, tid, vid, ready]);
  useEffect(() => {
    if (mode !== 'sandbox' || !ready) return;
    return autosaveSandbox();
  }, [mode, ready]);
  useEffect(() => {
    if (mode !== 'stage' || !stageId || !ready) return;
    let t = 0;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.nodes === prev.nodes && s.edges === prev.edges) return;
      clearTimeout(t);
      t = window.setTimeout(() => {
        const st = useStore.getState();
        if (st.stageId === stageId) useProgress.getState().saveDraft(stageId, st.nodes.map((n) => ({ ...n, selected: false })), st.edges);
      }, 500);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, [mode, stageId, ready]);
  return ready;
}

export function Designer({ mode = 'sandbox', stageId, variant }: { mode?: Mode; stageId?: string; variant?: { tid: string; vid: string } }) {
  const ready = useMode(mode, stageId, variant);
  if (!ready) return <div className="loading-screen">Sharpening pencils…</div>;
  return <DesignerInner mode={mode} />;
}

/** Smallest zoom the opening fit uses on wide screens, so card text stays readable. */
const READABLE = 0.75;

/** Room the overlays leave inside the canvas card (breadcrumb, parts drawer, step bar, controls), as fitView padding. */
function freeArea() {
  const card = document.querySelector('.canvas-card')?.getBoundingClientRect();
  const W = card?.width ?? window.innerWidth, H = card?.height ?? window.innerHeight;
  const ox = card?.left ?? 0, oy = card?.top ?? 0;
  const box = (sel: string) => {
    const e = document.querySelector(sel);
    if (!e || getComputedStyle(e).display === 'none') return null;
    const r = e.getBoundingClientRect();
    return r.width > 0 ? r : null;
  };
  let top = 72, left = 32, right = 32, bottom = 72;
  const crumb = box('.crumb');
  if (crumb) top = Math.max(top, crumb.bottom - oy + 24);
  const lib = box('.library');
  if (lib) left = Math.max(left, lib.right - ox + 24);
  const low = [box('.stepper'), box('.control-pill')].filter((r): r is DOMRect => !!r);
  for (const r of low) bottom = Math.max(bottom, oy + H - r.top + 20);
  if (left + right > W * 0.66) left = right = 24;
  if (top + bottom > H * 0.66) bottom = Math.max(24, H * 0.66 - top);
  const px = (n: number) => `${Math.round(n)}px` as const;
  return { top: px(top), bottom: px(bottom), left: px(left), right: px(right) };
}

function DesignerInner({ mode }: { mode: Mode }) {
  useLiveLoop();
  useAltToPlaceFreely();
  useEffect(() => {
    const stop = initHistory();
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const tag = el.tagName;
      // typing in a field keeps the browser's own copy / paste / undo
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable;
      if (e.key === 'Escape') useStore.getState().select(null);
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && !document.querySelector('[role="dialog"]')) {
        const k = e.key.toLowerCase();
        const run: Record<string, () => void> = {
          z: e.shiftKey ? redo : undo,
          y: redo,
          a: selectAll,
          c: () => void copySelection(),
          x: cutSelection,
          d: duplicate,
        };
        // let the browser copy text the user has highlighted on a panel
        if (k === 'c' && window.getSelection()?.toString()) return;
        if (run[k]) {
          e.preventDefault();
          run[k]();
        }
        return;
      }
      if (e.key === ' ' && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        const s = useStore.getState();
        s.setPlaying(!s.playing);
      }
    };
    // Ctrl/⌘+V: the paste event carries the clipboard without a permission prompt, including parts copied in another tab
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || document.querySelector('[role="dialog"]')) return;
      if (pasteText(e.clipboardData?.getData('text/plain'))) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      stop();
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <ReactFlowProvider>
      <div className={`stage shell mode-${mode}`}>
        <AppBar />
        <LiveCard />
        <main className="canvas-card">
          <Canvas />
          {/* where you are, and the part search beside it */}
          <div className="canvas-top">
            <Crumb />
            <PartSearch />
            <ExportMenu />
          </div>
          <Hints />
          <Library />
          <Inspector />
          <ControlPill />
          <Stepper />
        </main>
        <Results />
        <Toast />
      </div>
    </ReactFlowProvider>
  );
}
