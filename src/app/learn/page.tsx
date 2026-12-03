import type { Metadata } from 'next';
import { PathPage } from '@/ui/PathPage';

export const metadata: Metadata = { title: 'Learn — AISD' };

export default function Page() {
  return <PathPage />;
}
