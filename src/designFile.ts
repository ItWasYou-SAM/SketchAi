// Sketch-AI design files (.aisd) and share links.
// A file is readable JSON: { format, version, name, savedAt, design } where design is the same shape templates save
// (parts with positions and settings, wires, notes and sections). A share link carries that same file, compressed
// (deflate) and base64url-encoded, in the URL's #hash, so nothing is uploaded anywhere.
import type { Edge } from '@xyflow/react';
import { REGISTRY } from './engine/registry';
import { canvasToVariant, type FlowNode } from './store';
import type { VariantDraft } from './templates';

export const FILE_EXT = '.aisd';
const FORMAT = 'sketch-ai-design';
const VERSION = 1;
/** More parts than any real design; keeps a hostile file or link from freezing the tab. */
const MAX_PARTS = 2000;

export interface DesignFile {
  format: typeof FORMAT;
  version: number;
  name: string;
  savedAt: string;
  design: VariantDraft;
}

export type Opened = { ok: true; name: string; design: VariantDraft } | { ok: false; error: string };

/** The canvas as the text of an .aisd file. */
export function toFile(nodes: FlowNode[], edges: Edge[], name: string): string {
  const file: DesignFile = { format: FORMAT, version: VERSION, name: name.trim() || 'Untitled design', savedAt: new Date().toISOString(), design: canvasToVariant(nodes, edges) };
  return JSON.stringify(file, null, 2);
}

const NOT_OURS = 'This file isn’t a Sketch-AI design (.aisd).';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Reads and checks an .aisd file's text. Never throws: bad input comes back as a reason to show. */
export function fromFile(text: string): Opened {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: NOT_OURS };
  }
  if (!isObj(raw) || raw.format !== FORMAT || !isObj(raw.design)) return { ok: false, error: NOT_OURS };
  if (typeof raw.version !== 'number' || raw.version > VERSION) return { ok: false, error: 'This design was saved by a newer version of Sketch-AI. Reload the page and try again.' };
  return checkDesign(raw.design, str(raw.name, 120).trim() || 'Untitled design');
}

/** Checks and cleans a design (from a file, a link or an autosave) before it goes on the canvas. Never throws. */
export function checkDesign(d: unknown, name: string): Opened {
  if (!isObj(d) || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) return { ok: false, error: NOT_OURS };
  const notes = Array.isArray(d.annotations) ? d.annotations : [];
  if (d.nodes.length > MAX_PARTS || d.edges.length > MAX_PARTS * 4 || notes.length > MAX_PARTS) return { ok: false, error: 'This design is too large to open.' };

  const nodes: VariantDraft['nodes'] = [];
  const missing = new Set<string>();
  for (const n of d.nodes) {
    if (!isObj(n) || typeof n.id !== 'string' || typeof n.type !== 'string') return { ok: false, error: NOT_OURS };
    if (!REGISTRY[n.type]) missing.add(n.type);
    nodes.push({ id: n.id.slice(0, 120), type: n.type, params: isObj(n.params) ? (n.params as VariantDraft['nodes'][number]['params']) : {}, ...(typeof n.label === 'string' ? { label: str(n.label, 200) } : {}), x: num(n.x), y: num(n.y) });
  }
  if (missing.size) {
    const names = [...missing].map((t) => t.replace(/^(my|tpl):/, '')).slice(0, 5).join(', ');
    return { ok: false, error: `This design uses parts this browser doesn’t have (${names}). They were saved in someone else’s Sketch-AI; ask them to send the template too.` };
  }
  const ids = new Set(nodes.map((n) => n.id));
  // a wire whose ends are gone is dropped; the rest of the design still opens
  const edges: VariantDraft['edges'] = d.edges
    .filter((e): e is Record<string, unknown> => isObj(e) && typeof e.source === 'string' && typeof e.target === 'string' && ids.has(e.source) && ids.has(e.target))
    .map((e, i) => ({ id: typeof e.id === 'string' ? e.id.slice(0, 200) : `e${i}`, source: e.source as string, target: e.target as string, sourceHandle: typeof e.sourceHandle === 'string' ? e.sourceHandle : null, ...(typeof e.targetHandle === 'string' ? { targetHandle: e.targetHandle } : {}) }));
  const annotations: NonNullable<VariantDraft['annotations']> = notes.filter(isObj).map((a) => ({
    x: num(a.x),
    y: num(a.y),
    text: str(a.text),
    ...(a.kind === 'section' ? { kind: 'section' as const, w: Math.max(80, num(a.w)), h: Math.max(60, num(a.h)), ...(typeof a.color === 'string' ? { color: str(a.color, 40) } : {}) } : {}),
  }));
  return { ok: true, name, design: { nodes, edges, annotations } };
}

// ---------------------------------------------------------------- share links
const toB64Url = (bytes: Uint8Array) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64Url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const pipe = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

/** An .aisd file's text → a short URL-safe code (deflate + base64url). The file is compacted first. */
export async function encodeShare(fileText: string): Promise<string> {
  const compact = JSON.stringify(JSON.parse(fileText));
  return toB64Url(await pipe(new TextEncoder().encode(compact), new CompressionStream('deflate-raw')));
}

/** A share code → the file's text (pretty-printed, as a saved file would be), or null if the code is damaged. */
export async function decodeShare(code: string): Promise<string | null> {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(code) || code.length > 2_000_000) return null;
    const text = new TextDecoder().decode(await pipe(fromB64Url(code), new DecompressionStream('deflate-raw')));
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/** The URL hash key a share link uses: /sandbox#d=<code>. */
export const SHARE_KEY = 'd';
