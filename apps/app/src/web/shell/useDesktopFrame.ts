import { useEffect, useLayoutEffect } from 'react';

import { WINDOW_CONTROLS } from '~/desktop/interactions';
import type { DesktopFrameButtons } from '~/desktop/interactions';
import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

// The Mac app's window buttons sit in its top 48px (desktop-frame.css).
const FRAME_BAND = 48;

// oxlint-disable-next-line visor/comments -- where each system puts a window's buttons, and what React does to <html>
/**
 * The desktop app's window has no title bar, so the page makes room for its buttons, on the left on
 * a Mac (desktop-frame.css) and on the right on Windows and Linux (window-controls.css). React owns
 * <html> and drops attributes it didn't render, so this sets it once it has taken over. Says how far
 * tooltips keep from the edges, clear of the buttons.
 */
export const useDesktopFrame = () => {
  const { frame, windowControls } = useDesktopBridge()?.capabilities ?? {};

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-desktop-frame', Boolean(frame));
    document.documentElement.toggleAttribute('data-window-controls', Boolean(windowControls));
  }, [frame, windowControls]);

  if (windowControls) return WINDOW_CONTROLS.height;

  return frame ? FRAME_BAND : undefined;
};

const placeButtons = (spot: DesktopFrameButtons) => {
  desktopBridge()?.placeButtons(spot);
  document.documentElement.dataset.frameButtons = spot;
};

// The fixed rail leaves native buttons beside it; full-window views use the heading instead.
export const useFrameButtons = (spot: DesktopFrameButtons) => {
  useEffect(() => {
    placeButtons(spot);

    return () => placeButtons('heading');
  }, [spot]);
};
