import type { Metadata } from 'next';
import { Designer } from '@/ui/Designer';

export const metadata: Metadata = { title: 'Sandbox — Akriti' };

export default function Page() {
  return <Designer mode="sandbox" />;
}
