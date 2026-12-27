import type { BrowserWindow } from 'electrobun/main';

export const revealer =
  (window: Pick<BrowserWindow, 'isMinimized' | 'unminimize' | 'show' | 'activate'>) => () => {
    // oxlint-disable-next-line visor/comments -- Windows also takes a maximized window back to its smaller size here
    // So only one that is minimized.
    if (window.isMinimized()) window.unminimize();

    window.show();
    window.activate();
  };

// oxlint-disable-next-line visor/comments -- Windows gives the keyboard of a window you switch back to to the window itself, and Electrobun passes it on to the page only here
export const keepKeyboardInPage = (window: Pick<BrowserWindow, 'on' | 'activate'>) =>
  window.on('focus', () => window.activate());
