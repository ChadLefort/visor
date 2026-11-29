export const LAUNCH_SHOWN = '__visorLaunchShown';

export const LAUNCH_HANDLED = '__visorLaunchIntro';

export const LOADED_KEY = 'visor:loaded';

export const QUIET_START = 'quietStart';

export const launchShownScript = (shown: number) =>
  `Object.defineProperty(window, ${JSON.stringify(LAUNCH_SHOWN)}, { value: ${Math.trunc(shown)} });`;

export const switchedHere = () => QUIET_START in document.documentElement.dataset;

export const markSwitched = () => {
  document.documentElement.dataset[QUIET_START] = '';
};
