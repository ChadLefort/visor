import { useEffect, useLayoutEffect } from 'react';

import type { DesktopFrameButtons } from '~/desktop/interactions';
import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

// The Mac app's window buttons sit in its top 48px (desktop-frame.css).
const FRAME_BAND = 48;

/**
 * The Mac app's window has no title bar, so the page makes room for its buttons (desktop-frame.css);
 * Linux's has one. React owns <html> and drops attributes it didn't render, so this sets it once it
 * has taken over. Says how far tooltips keep from the edges, clear of the buttons.
 */
export const useDesktopFrame = () => {
  const frame = useDesktopBridge()?.capabilities.frame;

  useLayoutEffect(() => {
    if (frame) document.documentElement.setAttribute('data-desktop-frame', '');
  }, [frame]);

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
