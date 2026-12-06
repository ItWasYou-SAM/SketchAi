import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TemplateEditor } from '@/ui/TemplateEditor';

export const metadata: Metadata = { title: 'Template — Sketch-AI' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="loading-screen">Sharpening pencils…</div>}>
      <TemplateEditor tid={id} />
    </Suspense>
  );
}
