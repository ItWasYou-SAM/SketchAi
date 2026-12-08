import type { Metadata } from 'next';
import { ModelLab } from '@/ui/ModelLab';
import './lab.css';

export const metadata: Metadata = { title: 'Model Lab — Sketch-AI' };

export default function Page() {
  return <ModelLab />;
}
