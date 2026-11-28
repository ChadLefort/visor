import { useRouter } from '@tanstack/react-router';
import { runCommand } from '@visor/ui/commands/registry';
import { setDesktopKeys } from '@visor/ui/keys/keymap';
import { useEffect, useLayoutEffect } from 'react';

import type { DesktopFrameButtons } from '~/desktop/interactions';
import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

// The Mac app's menus open pages and run what the page offers right now, like the palette does.
export const useDesktopMenu = () => {
  const router = useRouter();

  useEffect(() => {
    const bridge = desktopBridge();

    // The menus take every ⌘ key, so key hints show them as the menus do.
    setDesktopKeys(Boolean(bridge));

    const stop = bridge?.onMenu((action) => {
      if ('command' in action) {
        runCommand(action.command);

        return;
      }

      void router.navigate({ to: action.go });
    });

    return () => {
      stop?.();
    };
  }, [router]);
};

/** The desktop app's Restart and Stop Backend, when its window shows this computer's backend. */
export const useDesktopRestart = () => useDesktopBridge()?.restartBackend;

export const useDesktopStop = () => useDesktopBridge()?.stopBackend;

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
