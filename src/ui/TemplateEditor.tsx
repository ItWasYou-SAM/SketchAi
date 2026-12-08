'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useHydrateProgress } from '../progress';
import { useTemplates } from '../templates';
import { Designer } from './Designer';
import { PageBar } from './TopBar';

/** Resolve `/templates/<tid>?v=<vid>` (falling back to the default variant) and open it on the canvas. */
export function TemplateEditor({ tid }: { tid: string }) {
  const hydrated = useHydrateProgress();
  const v = useSearchParams().get('v');
  const t = useTemplates((s) => s.templates.find((x) => x.id === tid));
  if (!hydrated) return <div className="loading-screen">Sharpening pencils…</div>;
  if (!t)
    return (
      <div className="page paper">
        <PageBar />
        <main className="path">
          <h1>That template isn’t in this notebook</h1>
          <p className="muted">It may have been deleted, or it was made in another browser — templates live in the browser you made them in. Export and import moves them.</p>
          <Link className="btn btn-primary" href="/templates">
            All templates
          </Link>
        </main>
      </div>
    );
  const vid = t.variants.some((x) => x.id === v) ? v! : t.defaultVariant;
  return <Designer mode="template" variant={{ tid, vid }} />;
}
