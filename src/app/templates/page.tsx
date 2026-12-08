import type { Metadata } from 'next';
import { TemplatesPage } from '@/ui/TemplatesPage';

export const metadata: Metadata = { title: 'Templates — Sketch-AI' };

export default function Page() {
  return <TemplatesPage />;
}
