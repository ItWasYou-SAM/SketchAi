'use client';
// Share and export, beside the part search: save the canvas as a PNG image, copy a link that opens the design,
// save or open an .aisd design file. Links carry the design in the URL's #hash (see designFile.ts), so
// nothing is uploaded.
import { getNodesBounds, getViewportForBounds, useReactFlow } from '@xyflow/react';
import { Check, FileDown, FolderOpen, ImageDown, Link2, Share2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { STAGES } from '../engine/curriculum';
import { TEMPLATES } from '../engine/templates';
import { encodeShare, FILE_EXT, SHARE_KEY, toFile } from '../designFile';
import { openDesignText } from './openDesign';
import { useStore } from '../store';
import { useTemplates } from '../templates';

/** What the design on the canvas is called: the opened file, the example, the stage or the template variant. */
function currentName(): string {
  const s = useStore.getState();
  if (s.mode === 'stage') return STAGES.find((x) => x.id === s.stageId)?.title ?? 'Stage design';
  if (s.mode === 'template' && s.editing) {
    const t = useTemplates.getState().templates.find((x) => x.id === s.editing!.tid);
    const v = t?.variants.find((x) => x.id === s.editing!.vid);
    return [t?.name, v?.name].filter(Boolean).join(' · ') || 'Template';
  }
  if (s.templateId === 'file') return s.designName || 'Untitled design';
  return TEMPLATES.find((x) => x.id === s.templateId)?.name ?? 'Sandbox design';
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'design';

function download(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function ExportMenu() {
  const [open, setOpenRaw] = useState(false);
  const setOpen = (v: boolean | ((o: boolean) => boolean)) =>
    setOpenRaw((o) => {
      const next = typeof v === 'function' ? v(o) : v;
      if (next !== o) {
        setDone(null);
        setLink(null);
      }
      return next;
    });
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const router = useRouter();
  const { getNodes } = useReactFlow();

  // close on a click outside or Esc
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  useEffect(() => {
    if (open) requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus());
  }, [open]);

  const fileText = () => {
    const s = useStore.getState();
    return toFile(s.nodes.map((n) => ({ ...n, selected: false })), s.edges, currentName());
  };

  const saveImage = async () => {
    setBusy('image');
    try {
      const { toPng } = await import('html-to-image');
      const nodes = getNodes();
      if (!nodes.length) throw new Error('empty');
      const b = getNodesBounds(nodes);
      const pad = 48;
      // 1:1 with the canvas, capped so huge designs still save
      const scale = Math.min(1, 4000 / (b.width + pad * 2), 4000 / (b.height + pad * 2));
      const w = Math.round((b.width + pad * 2) * scale);
      const h = Math.round((b.height + pad * 2) * scale);
      const vp = getViewportForBounds(b, w, h, 0.05, 2, `${pad * scale}px`);
      const el = document.querySelector<HTMLElement>('.react-flow__viewport');
      if (!el) throw new Error('no canvas');
      const url = await toPng(el, {
        backgroundColor: getComputedStyle(document.body).backgroundColor || '#f6f3ee',
        width: w,
        height: h,
        pixelRatio: 2,
        style: { width: `${w}px`, height: `${h}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
        // connection points and the "drop here" hints are editing aids, not part of the picture
        filter: (n) => !(n instanceof HTMLElement && (n.classList.contains('react-flow__handle') || n.classList.contains('react-flow__edgeupdater'))),
      });
      download(url, `${slug(currentName())}.png`);
      setDone('image');
    } catch {
      useStore.setState({ error: 'Couldn’t make the image. Try again, or zoom out a little first.' });
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    setBusy('link');
    try {
      const url = `${window.location.origin}/sandbox#${SHARE_KEY}=${await encodeShare(fileText())}`;
      try {
        await navigator.clipboard.writeText(url);
        setDone('link');
      } catch {
        // no clipboard permission: show the link to copy by hand
        setLink(url);
      }
    } finally {
      setBusy(null);
    }
  };

  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([fileText()], { type: 'application/json' }));
    download(url, `${slug(currentName())}${FILE_EXT}`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setDone('file');
  };

  const openFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5_000_000) {
      useStore.setState({ error: 'That file is too large to be a Sketch-AI design.' });
      return;
    }
    if (await openDesignText(await f.text(), router)) setOpen(false);
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  const item = (key: string, icon: React.ReactNode, label: string, hint: string, run: () => void) => (
    <button role="menuitem" className="ex-item" onClick={run} disabled={busy !== null} aria-describedby={`${menuId}-${key}`}>
      <span className="ex-icon" aria-hidden="true">
        {done === key ? <Check size={16} /> : icon}
      </span>
      <span className="ex-text">
        <span className="ex-label">{busy === key ? 'Working…' : done === key ? doneLabel[key] : label}</span>
        <span className="ex-hint" id={`${menuId}-${key}`}>
          {hint}
        </span>
      </span>
    </button>
  );

  return (
    <div className="export" ref={wrap}>
      <button className="export-trigger" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} title="Share or export this design">
        <Share2 size={16} aria-hidden="true" />
        <span>Share</span>
      </button>
      {open && (
        <div className="ex-menu" role="menu" id={menuId} aria-label="Share or export" onKeyDown={onMenuKey}>
          {item('link', <Link2 size={16} />, 'Copy share link', 'Anyone with the link opens this design in the Sandbox', copyLink)}
          {link && (
            <input className="ex-link" readOnly value={link} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} autoFocus />
          )}
          {item('image', <ImageDown size={16} />, 'Download image', 'The whole design as a PNG', saveImage)}
          <div className="ex-sep" role="separator" />
          {item('file', <FileDown size={16} />, `Save design file (${FILE_EXT})`, 'Keep it, or send it to someone', saveFile)}
          {item('open', <FolderOpen size={16} />, 'Open design file…', `Open a ${FILE_EXT} file in the Sandbox`, () => document.getElementById(`${menuId}-file`)?.click())}
          <input
            id={`${menuId}-file`}
            type="file"
            accept={`${FILE_EXT},.json,application/json`}
            hidden
            onChange={(e) => {
              void openFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <p className="ex-status" role="status" aria-live="polite">
            {done ? doneLabel[done] : ''}
          </p>
        </div>
      )}
    </div>
  );
}

const doneLabel: Record<string, string> = { link: 'Link copied', image: 'Image saved', file: 'Design file saved' };
