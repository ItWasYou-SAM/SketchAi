import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { STAGES } from '@/engine/curriculum';
import { StageGate } from '@/ui/StageGate';

export function generateStaticParams() {
  return STAGES.map((s) => ({ id: s.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const s = STAGES.find((x) => x.id === id);
  return { title: s ? `Stage ${s.n}: ${s.title} — Sketch-AI` : 'Sketch-AI' };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!STAGES.some((s) => s.id === id)) notFound();
  return <StageGate id={id} />;
}
