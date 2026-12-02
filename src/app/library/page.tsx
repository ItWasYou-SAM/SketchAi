import type { Metadata } from 'next';
import { LibraryPage } from '@/ui/LibraryPage';

export const metadata: Metadata = { title: 'Component Library — AISD' };

export default function Page() {
  return <LibraryPage />;
}
