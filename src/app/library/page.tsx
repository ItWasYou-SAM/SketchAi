import type { Metadata } from 'next';
import { LibraryPage } from '@/ui/LibraryPage';

export const metadata: Metadata = { title: 'Component Library — Akriti' };

export default function Page() {
  return <LibraryPage />;
}
