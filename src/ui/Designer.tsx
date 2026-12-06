'use client';
import { Background, BackgroundVariant, Controls, PanOnScrollMode, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveSim } from '../engine/live';
import { CATEGORIES, REGISTRY } from '../engine/registry';
import { useHydrateProgress, useProgress } from '../progress';
import { canvasToVariant, fromVariant, toDesign, useStore, type Mode } from '../store';
import { useTemplates } from '../templates';
import { AlignBar, Guides, useAltToPlaceFreely } from './Alignment';
import { copySelection, cutSelection, duplicate, initHistory, pasteText, redo, selectAll, undo } from '../editing';
import { VariantBar } from './VariantBar';
import { StagePanel } from './StagePanel';
import { FlowEdge } from './FlowEdge';
import { Hud, RightActions } from './Hud';
import { Inspector } from './Inspector';
import { Library } from './Library';
import { LiveNode } from './LiveNode';
import { CanvasTools, NoteNode, SectionNode } from './CanvasNotes';
import { Results } from './Results';
import { Brand } from './TopBar';
import { Tour } from './Tour';

const nodeTypes = { component: LiveNode, note: NoteNode, section: SectionNode };
const edgeTypes = { flow: FlowEdge };
const TICK_MS = 100;

/** Drives the LiveSim from the store: design edits apply instantly, time advances while playing. */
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

  // leave room for the floating panels (palette left, HUD top, tour right, status bottom)
  const paletteOpen = useStore((s) => s.paletteOpen);
  const mode = useStore((s) => s.mode);
  useEffect(() => {
    const fit = () => fitView({ padding: freeArea(), duration: 450, maxZoom: 1 });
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
  }, [templateId, stageKey, paletteOpen, mode, fitView]);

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
        <Controls showInteractive={false} position="bottom-right" orientation="horizontal" />
        <Guides />
      </ReactFlow>
      <AlignBar />
      <CanvasTools />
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

function StatusBar() {
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const t = useStore((s) => s.snapshot?.system.t ?? 0);
  const inFlight = useStore((s) => s.snapshot?.system.inFlight ?? 0);
  const comps = nodes.filter((n) => n.type === 'component');
  const byCat = CATEGORIES.map((c) => [c, comps.filter((n) => REGISTRY[n.data.type]?.category === c).length] as const).filter(([, n]) => n > 0);
  return (
    <div className="float statusbar">
      <span>{comps.length} components</span>
      <span className="muted">{byCat.map(([c, n]) => `${n} ${c.toLowerCase()}`).join(', ')}</span>
      <span>{edges.length} connections</span>
      <span>{Math.round(inFlight)} in flight</span>
      <span>
        Time <b>{t.toFixed(1)}s</b>
      </span>
    </div>
  );
}

function Hints() {
  const sel = useStore((s) => s.selected);
  return (
    <div className="hints">
      {sel ? (
        <>
          <span>Edit settings live</span>
          <span>Delete to remove</span>
          <span>Esc to deselect</span>
        </>
      ) : (
        <>
          <span>Scroll to pan</span>
          <span>Pinch or Ctrl+scroll to zoom</span>
          <span>Drag from palette</span>
          <span>Double-click for a note</span>
          <span>Space to pause</span>
        </>
      )}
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
    else if (s.mode !== 'sandbox') s.loadTemplate('rag');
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

/** Room the floating panels leave on the canvas, measured from the page, as fitView padding. */
function freeArea() {
  const W = window.innerWidth, H = window.innerHeight;
  const box = (sel: string) => {
    const e = document.querySelector(sel);
    if (!e || getComputedStyle(e).display === 'none') return null;
    const r = e.getBoundingClientRect();
    return r.width > 0 ? r : null;
  };
  const tops = [...document.querySelectorAll('.top-row > *')].map((e) => e.getBoundingClientRect().bottom);
  let top = Math.max(80, ...tops) + 24, left = 32, right = 32, bottom = 64;
  for (const sel of ['.library', '.stage-panel', '.tour', '.inspector']) {
    const r = box(sel);
    if (!r) continue;
    // a bottom sheet (touch layout) takes the bottom; a side panel takes its side
    if (r.width > W * 0.8) bottom = Math.max(bottom, H - r.top + 24);
    else if (r.left < W / 2) left = Math.max(left, r.right + 24);
    else right = Math.max(right, W - r.left + 24);
  }
  // never squeeze the design into less than a third of the screen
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
      <div className="stage">
        <Canvas />
        <div className="top-row">
          <Brand />
          <Hud />
          <RightActions />
        </div>
        <Hints />
        <Library />
        {mode === 'stage' ? <StagePanel /> : mode === 'template' ? <VariantBar /> : <Tour />}
        <Inspector />
        <StatusBar />
        <Results />
        <Toast />
      </div>
    </ReactFlowProvider>
  );
}
