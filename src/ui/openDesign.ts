// Opening a design (file text) in the sandbox, shared by the Share menu.
import type { useRouter } from 'next/navigation';
import { encodeShare, fromFile, SHARE_KEY } from '../designFile';
import { useStore } from '../store';

/** Opens a design in the sandbox: in place when already there, else by navigating to its share link. */
export async function openDesignText(text: string, router: ReturnType<typeof useRouter>) {
  const r = fromFile(text);
  if (!r.ok) {
    useStore.setState({ error: r.error });
    return false;
  }
  const code = await encodeShare(text);
  if (window.location.pathname === '/sandbox') {
    useStore.getState().loadDesign(r.design, r.name);
    // autosaved from here on; an old share link in the address would reopen the original on reload
    if (window.location.hash) history.replaceState(null, '', window.location.pathname);
  } else router.push(`/sandbox#${SHARE_KEY}=${code}`);
  return true;
}
