import { redirect } from 'next/navigation';

// Everyone lands in the sandbox first; the templates gallery lives at /templates.
export default function Page() {
  redirect('/sandbox');
}
