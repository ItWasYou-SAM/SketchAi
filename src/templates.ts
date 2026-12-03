'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SavedComponent } from './engine/composite';
import { appendStageVariant, blankVariant, draftRefs, sanitizeTemplates, importTemplates, migrateLegacy, newId, registerAll, toSaved, variantType, wouldCycle, type Template, type TemplateVariant } from './engine/templateModel';
import type { Category } from './engine/types';

/** Where a template variant is edited. */
export const editorHref = (tid: string, vid: string) => `/templates/${encodeURIComponent(tid)}?v=${encodeURIComponent(vid)}`;

export type VariantDraft = Pick<TemplateVariant, 'nodes' | 'edges' | 'annotations'>;

interface TemplatesState {
  hydrated: boolean;
  migrated: boolean;
  templates: Template[];
  /** Unsaved canvas edits, keyed by variant type. */
  drafts: Record<string, VariantDraft>;
  broken: string[];
  create: (input: { name: string; kind: Template['kind']; category: Category; glyph?: string; description?: string; from?: TemplateVariant }) => Template;
  rename: (tid: string, name: string) => void;
  setMeta: (tid: string, patch: Partial<Pick<Template, 'description' | 'category' | 'glyph'>>) => void;
  duplicate: (tid: string) => Template | undefined;
  remove: (tid: string) => void;
  addVariant: (tid: string, from?: TemplateVariant, name?: string) => TemplateVariant | undefined;
  renameVariant: (tid: string, vid: string, name: string) => void;
  removeVariant: (tid: string, vid: string) => void;
  setDefault: (tid: string, vid: string) => void;
  /** Store a canvas into a variant. Throws with a user-facing message when it cannot be saved. */
  saveVariant: (tid: string, vid: string, patch: Pick<TemplateVariant, 'nodes' | 'edges' | 'annotations' | 'metrics'>) => void;
  setDraft: (tid: string, vid: string, d: VariantDraft | null) => void;
  importJson: (json: string) => { added: number; skipped: string[] };
  addStageTemplate: (stageId: string, name: string, sc: SavedComponent) => void;
}

const KEY_NAME = 'aisd-templates-v1';
const now = () => Date.now();
const copyVariant = (v: TemplateVariant, name: string): TemplateVariant => ({ ...structuredClone(v), id: newId('v'), name, updatedAt: now() });

export const useTemplates = create<TemplatesState>()(
  persist(
    (set, get) => {
      /** Every change re-registers the engine types, so designs using a template pick it up. */
      const commit = (templates: Template[], extra: Partial<TemplatesState> = {}) => {
        const { broken } = registerAll(templates, draftRefs(extra.drafts ?? get().drafts));
        set({ templates, broken, ...extra });
      };
      const patchT = (tid: string, f: (t: Template) => Template) => commit(get().templates.map((t) => (t.id === tid ? { ...f(t), updatedAt: now() } : t)));
      return {
        hydrated: false,
        migrated: false,
        templates: [],
        drafts: {},
        broken: [],
        create: ({ name, kind, category, glyph, description, from }) => {
          const v = from ? copyVariant(from, 'v1') : blankVariant(kind, 'v1');
          const t: Template = { id: newId('t'), name, kind, category, glyph: glyph ?? name.trim().charAt(0).toUpperCase() ?? '★', description, createdAt: now(), updatedAt: now(), defaultVariant: v.id, variants: [v] };
          commit([...get().templates, t]);
          return t;
        },
        rename: (tid, name) => patchT(tid, (t) => ({ ...t, name })),
        setMeta: (tid, patch) => patchT(tid, (t) => ({ ...t, ...patch })),
        duplicate: (tid) => {
          const src = get().templates.find((t) => t.id === tid);
          if (!src) return;
          const variants = src.variants.map((v) => ({ ...structuredClone(v), id: newId('v') }));
          const def = variants[src.variants.findIndex((v) => v.id === src.defaultVariant)] ?? variants[0];
          const t: Template = { ...structuredClone(src), id: newId('t'), name: `${src.name} (copy)`, origin: undefined, createdAt: now(), updatedAt: now(), variants, defaultVariant: def.id };
          commit([...get().templates, t]);
          return t;
        },
        remove: (tid) => {
          const drafts = Object.fromEntries(Object.entries(get().drafts).filter(([k]) => !k.startsWith(`tpl:${tid}:`)));
          commit(
            get().templates.filter((t) => t.id !== tid),
            { drafts },
          );
        },
        addVariant: (tid, from, name) => {
          const t = get().templates.find((x) => x.id === tid);
          if (!t) return;
          const label = name ?? `v${t.variants.length + 1}`;
          const v = from ? copyVariant(from, label) : blankVariant(t.kind, label);
          patchT(tid, (x) => ({ ...x, variants: [...x.variants, v] }));
          return v;
        },
        renameVariant: (tid, vid, name) => patchT(tid, (t) => ({ ...t, variants: t.variants.map((v) => (v.id === vid ? { ...v, name } : v)) })),
        removeVariant: (tid, vid) => {
          const t = get().templates.find((x) => x.id === tid);
          if (!t || t.variants.length <= 1) return;
          const variants = t.variants.filter((v) => v.id !== vid);
          const drafts = { ...get().drafts };
          delete drafts[variantType(tid, vid)];
          set({ drafts });
          patchT(tid, (x) => ({ ...x, variants, defaultVariant: x.defaultVariant === vid ? variants[0].id : x.defaultVariant }));
        },
        setDefault: (tid, vid) => patchT(tid, (t) => ({ ...t, defaultVariant: vid })),
        saveVariant: (tid, vid, patch) => {
          const t = get().templates.find((x) => x.id === tid);
          const v = t?.variants.find((x) => x.id === vid);
          if (!t || !v) throw new Error('This template no longer exists.');
          const next: TemplateVariant = { ...v, ...patch, updatedAt: now() };
          if (wouldCycle(get().templates, tid, next)) throw new Error('A template cannot contain itself.');
          toSaved(t, next); // validates the boundary wiring
          const drafts = { ...get().drafts };
          delete drafts[variantType(tid, vid)];
          set({ drafts });
          patchT(tid, (x) => ({ ...x, variants: x.variants.map((w) => (w.id === vid ? next : w)) }));
        },
        setDraft: (tid, vid, d) => {
          const drafts = { ...get().drafts };
          if (d) drafts[variantType(tid, vid)] = d;
          else delete drafts[variantType(tid, vid)];
          set({ drafts });
        },
        importJson: (json) => {
          const r = importTemplates(json, get().templates);
          if (r.added.length) commit([...get().templates, ...r.added]);
          return { added: r.added.length, skipped: r.skipped };
        },
        addStageTemplate: (stageId, name, sc) => commit(appendStageVariant(get().templates, stageId, name, sc)),
      };
    },
    {
      name: KEY_NAME,
      skipHydration: true,
      partialize: (s) => ({ templates: s.templates, drafts: s.drafts, migrated: s.migrated }),
    },
  ),
);

/** Rehydrate templates, copy legacy stage saves in once, and register every variant with the engine. */
const KEY = KEY_NAME;

/** Stored drafts that still look like canvases. */
function cleanDrafts(raw: unknown): Record<string, VariantDraft> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k, d]) => k.startsWith('tpl:') && Array.isArray(d?.nodes) && Array.isArray(d?.edges))) as Record<string, VariantDraft>;
}

/** Read storage again (another tab saved) and re-register everything. */
async function reload() {
  await Promise.resolve(useTemplates.persist.rehydrate());
  const s = useTemplates.getState();
  const templates = sanitizeTemplates(s.templates);
  const drafts = cleanDrafts(s.drafts);
  const { broken } = registerAll(templates, draftRefs(drafts));
  useTemplates.setState({ templates, drafts, broken });
}

/** Rehydrate templates, copy legacy stage saves in once, and register every variant with the engine. Never throws. */
export async function hydrateTemplates(legacy: SavedComponent[]) {
  if (useTemplates.getState().hydrated) return;
  try {
    await reload();
    const s = useTemplates.getState();
    if (!s.migrated) {
      const mine = new Set(s.templates.map((t) => t.id));
      const templates = [...s.templates, ...migrateLegacy(legacy).filter((t) => !mine.has(t.id))];
      const { broken } = registerAll(templates, draftRefs(s.drafts));
      useTemplates.setState({ templates, broken, migrated: true });
    }
  } catch (e) {
    console.error('Could not load templates', e);
  }
  useTemplates.setState({ hydrated: true });
  // another tab saved: pick it up, so a stale write from here cannot wipe it
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) reload().catch((err) => console.error('Could not sync templates', err));
  });
}
