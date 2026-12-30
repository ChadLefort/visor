import { useLayoutEffect } from 'react';

import { WINDOW_CONTROLS } from '~/desktop/interactions';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';

// oxlint-disable-next-line visor/comments -- where Windows and Linux put a window's buttons, and what React does to <html>
/**
 * The desktop app's window has no title bar, so the page makes room for its buttons on the right
 * (window-controls.css). React owns <html> and drops attributes it didn't render, so this sets it
 * once it has taken over. Says how far tooltips keep from the edges, clear of the buttons.
 */
export const useDesktopFrame = () => {
  const windowControls = useDesktopBridge()?.capabilities.windowControls;

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-window-controls', Boolean(windowControls));
  }, [windowControls]);

  return windowControls ? WINDOW_CONTROLS.height : undefined;
};
