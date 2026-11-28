/**
 * The names the desktop window's preload, the page's head script and the app hand the launch over
 * by. The head script reads them to decide whether the intro plays and whether this load is a
 * switch between instances, which the loading screen then reads.
 */

/** Set by the window's preload on the page it launched with: when its launch page began the intro. */
export const LAUNCH_SHOWN = '__visorLaunchShown';

/** Set once the head script has run, since the head can run again on navigation. */
export const LAUNCH_HANDLED = '__visorLaunchIntro';

/** Kept for the window's session once a page has loaded in it, so loading again is a switch back. */
export const LOADED_KEY = 'visor:loaded';

/**
 * The root's dataset key marking a switch, which `loading.css` reads as `data-quiet-start` to
 * hide the mascot.
 */
export const QUIET_START = 'quietStart';

/** The preload's line telling the page it launched with when the launch intro began. */
export const launchShownScript = (shown: number) =>
  `Object.defineProperty(window, ${JSON.stringify(LAUNCH_SHOWN)}, { value: ${Math.trunc(shown)} });`;

/** Whether this page was switched to, or back to, as the head script marked it. */
export const switchedHere = () => QUIET_START in document.documentElement.dataset;

export const markSwitched = () => {
  document.documentElement.dataset[QUIET_START] = '';
};
