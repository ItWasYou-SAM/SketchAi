import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { STAGES } from '@/engine/curriculum';
import { LESSONS } from '@/engine/lessons';
import { LessonPage } from '@/ui/lesson/LessonPage';

export function generateStaticParams() {
  return STAGES.filter((s) => LESSONS[s.id]).map((s) => ({ id: s.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const s = STAGES.find((x) => x.id === id);
  return { title: s ? `Lesson ${s.n}: ${s.title} — Sketch-AI` : 'Sketch-AI' };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!STAGES.some((s) => s.id === id) || !LESSONS[id]) notFound();
  return <LessonPage id={id} />;
}
