import type { Metadata } from 'next';
import { ModelLab } from '@/ui/ModelLab';

export const metadata: Metadata = { title: 'Model Lab — AISD' };

export default function Page() {
  return <ModelLab />;
}
