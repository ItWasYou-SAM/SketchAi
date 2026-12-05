import type { Metadata } from 'next';
import { ModelLab } from '@/ui/ModelLab';

export const metadata: Metadata = { title: 'Model Lab — Akriti' };

export default function Page() {
  return <ModelLab />;
}
