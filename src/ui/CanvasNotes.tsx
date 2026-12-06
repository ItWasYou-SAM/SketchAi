'use client';
// Notes (plain handwritten text) and sections (tinted, labelled areas behind the parts) on the canvas,
// and the buttons that add them.
import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react';
import { SquareDashed, StickyNote } from 'lucide-react';
import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SECTION_COLORS, useStore, type FlowNode } from '../store';

const setEditing = (id: string) => useStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, editing: true } } : n)) }));

// Enter types a new line; Ctrl/⌘+Enter or Esc finishes; keys never reach the canvas shortcuts
const finishKeys = (e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>, multiline: boolean) => {
  e.stopPropagation();
  if (e.key === 'Escape' || (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey))) {
    e.preventDefault();
    e.currentTarget.blur();
  }
};

function NoteNodeImpl({ id, data }: NodeProps<FlowNode>) {
  const setNoteText = useStore((s) => s.setNoteText);
  const box = useRef<HTMLTextAreaElement>(null);
  // a new node stays hidden until React Flow has measured it, and then React Flow focuses its wrapper:
  // keep asking for focus for a few frames until the box has it
  useEffect(() => {
    if (!data.editing) return;
    let tries = 0;
    let f = 0;
    const grab = () => {
      const el = box.current;
      if (el && document.activeElement !== el) el.focus();
      if (document.activeElement !== el && tries++ < 30) f = requestAnimationFrame(grab);
      else if (tries < 30 && tries++ < 3) f = requestAnimationFrame(grab); // hold it a couple more frames in case focus is taken back
    };
    f = requestAnimationFrame(grab);
    return () => cancelAnimationFrame(f);
  }, [data.editing]);
  if (data.editing)
    return (
      <textarea
        ref={box}
        className="note note-edit nodrag nowheel"
        defaultValue={data.text}
        placeholder="Write a note…"
        aria-label="Note"
        rows={Math.max(2, (data.text ?? '').split('\n').length + 1)}
        onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => {
          const t = e.currentTarget;
          t.style.height = 'auto';
          t.style.height = `${t.scrollHeight}px`;
        }}
        onKeyDown={(e) => finishKeys(e, true)}
        onBlur={(e) => setNoteText(id, e.currentTarget.value)}
      />
    );
  return (
    <div className="note" onDoubleClick={() => setEditing(id)} title="Double-click to edit">
      {data.text}
    </div>
  );
}
export const NoteNode = memo(NoteNodeImpl);

function SectionNodeImpl({ id, data, selected }: NodeProps<FlowNode>) {
  const setSection = useStore((s) => s.setSection);
  const [naming, setNaming] = useState(false);
  return (
    <>
      <NodeResizer isVisible={!!selected} minWidth={160} minHeight={100} lineClassName="sec-line" handleClassName="sec-handle" />
      <div className={`section sec-${data.color ?? 'grey'}`}>
        <div className="section-head">
          {naming ? (
            <input
              className="section-name nodrag"
              autoFocus
              defaultValue={data.text}
              aria-label="Section name"
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => finishKeys(e, false)}
              onBlur={(e) => {
                setSection(id, { text: e.currentTarget.value.trim() || data.text });
                setNaming(false);
              }}
            />
          ) : (
            <span className="section-name" onDoubleClick={() => setNaming(true)} title="Double-click to rename">
              {data.text}
            </span>
          )}
          {selected && !naming && (
            <span className="section-colors nodrag" role="group" aria-label="Section colour">
              {SECTION_COLORS.map((c) => (
                <button key={c} className={`sec-swatch sec-${c} ${c === (data.color ?? 'grey') ? 'on' : ''}`} aria-label={`${c} section`} title={c} onClick={() => setSection(id, { color: c })} />
              ))}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
export const SectionNode = memo(SectionNodeImpl);

/** Bottom-right, beside the zoom buttons. */
export function CanvasTools() {
  const { screenToFlowPosition } = useReactFlow();
  const centre = () => {
    const r = document.querySelector('.canvas')?.getBoundingClientRect();
    return screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 });
  };
  const addSection = () => {
    const s = useStore.getState();
    const picked = s.nodes.filter((n) => n.selected && n.type !== 'section');
    if (picked.length) {
      // wrap the selection, leaving room for the name above
      const bx = picked.map((n) => ({ x: n.position.x, y: n.position.y, r: n.position.x + (n.measured?.width ?? 272), b: n.position.y + (n.measured?.height ?? 120) }));
      const x = Math.min(...bx.map((b) => b.x)) - 32, y = Math.min(...bx.map((b) => b.y)) - 56;
      s.addSection({ x, y, w: Math.max(...bx.map((b) => b.r)) + 32 - x, h: Math.max(...bx.map((b) => b.b)) + 32 - y });
    } else {
      const c = centre();
      s.addSection({ x: c.x - 240, y: c.y - 160, w: 480, h: 320 });
    }
  };
  return (
    <div className="float sketch-card canvas-tools" role="toolbar" aria-label="Add to canvas">
      <button className="icon-btn" onClick={() => { const c = centre(); useStore.getState().addNote({ x: c.x - 80, y: c.y - 20 }); }} title="Add a note (or double-click the canvas)" aria-label="Add a note">
        <StickyNote size={18} aria-hidden="true" />
      </button>
      <button className="icon-btn" onClick={addSection} title="Add a section (wraps the selected parts)" aria-label="Add a section">
        <SquareDashed size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
