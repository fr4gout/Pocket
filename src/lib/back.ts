/**
 * One Back for every platform: Android hardware/gesture back, mouse back button,
 * Alt+← on desktop, and the on-screen back arrow.
 *  1. close the topmost sheet/menu,
 *  2. else step back through in-app history,
 *  3. else go up to the parent screen.
 * Returns false when there is nowhere left to go (Home with nothing open).
 */
import { closeTopOverlay } from '../ui/overlay';

/* In-app history position, stored on each entry so Back never leaves the app. */
let index = 0;
const stateIndex = () => (typeof history.state?.i === 'number' ? (history.state.i as number) : null);

if (typeof window !== 'undefined') {
  index = stateIndex() ?? 0;
  if (stateIndex() == null) history.replaceState({ ...history.state, i: 0 }, '');
  window.addEventListener('popstate', () => {
    const i = stateIndex();
    if (i != null) index = i;
  });
  window.addEventListener('hashchange', () => {
    const i = stateIndex();
    if (i != null) index = i;
    else history.replaceState({ ...history.state, i: ++index }, ''); // a new page was opened
  });
}

/** Current entry's index, so overlay entries share it (they are not pages). */
export const historyIndex = () => index;

const TABS = ['/overview', '/transactions', '/insights', '/more'];
const INSIGHTS = ['/plan', '/reports', '/budgets'];

export function parentOf(path: string, mobile: boolean): string | null {
  if (path === '/overview') return null;
  if (path.startsWith('/accounts/') || path === '/check') return '/accounts';
  if (TABS.includes(path)) return '/overview';
  if (mobile) return INSIGHTS.includes(path) ? '/insights' : '/more';
  return '/overview';
}

export function goBack(path: string, mobile: boolean): boolean {
  if (closeTopOverlay()) return true;
  if (index > 0) {
    history.back();
    return true;
  }
  const up = parentOf(path, mobile);
  if (!up) return false;
  location.replace('#' + up);
  return true;
}
