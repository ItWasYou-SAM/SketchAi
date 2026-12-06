import type { Metadata } from 'next';
import { Designer } from '@/ui/Designer';

export const metadata: Metadata = { title: 'Sandbox — Sketch-AI' };

export default function Page() {
  return <Designer mode="sandbox" />;
}
