// Connection points. Every part can be wired from any of its four sides; the side only decides where the line is
// drawn. A handle named after a side carries the part's first (only) output, so the engine reads it as no port.
export const SIDES = ['left', 'top', 'right', 'bottom'] as const;
export type Side = (typeof SIDES)[number];
const SIDE_SET = new Set<string>(SIDES);
export const isSide = (h: string | null | undefined): h is Side => !!h && SIDE_SET.has(h);
/** The output port an edge leaves from: null (the first output) when it leaves from a side handle. */
export const portOf = (h: string | null | undefined): string | null => (isSide(h) ? null : (h ?? null));

/** The handle on a part that plugs into a host (tools into an agent, prompt caching into a model). A line ending
 *  on it is an attachment, not a step in the chain: the host is its source. */
export const ATTACH = 'attach';
export const isAttachEdge = (e: { targetHandle?: string | null }) => e.targetHandle === ATTACH;
