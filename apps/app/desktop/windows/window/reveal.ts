import type { BrowserWindow } from 'electrobun/main';

export const revealer =
  (window: Pick<BrowserWindow, 'isMinimized' | 'unminimize' | 'show' | 'activate'>) => () => {
    // oxlint-disable-next-line visor/comments -- Windows also takes a maximized window back to its smaller size here
    // So only one that is minimized.
    if (window.isMinimized()) window.unminimize();

    window.show();
    window.activate();
  };
