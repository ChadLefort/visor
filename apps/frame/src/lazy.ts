// The dashboard's code, with the voice screens and the idle cards, split from the idle page's so the
// first paint doesn't wait on it. `useModule` loads it.

export const loadActive = () => import('./active/Active');

/** The quick controls' sheet, from the dashboard's header. */
export const loadQuick = () => import('./quick/QuickControls');
