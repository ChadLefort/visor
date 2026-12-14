import { WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import { useLayoutEffect } from 'react';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

const windowLook = createStore<{ look?: WindowLook }>()(() => ({}));

// React owns <html> and drops attributes it didn't render, so this runs once it has taken over.
const apply = (look: WindowLook) => {
  const root = document.documentElement;

  if (look.opacity < 1) {
    root.setAttribute('data-window-translucent', '');
    root.style.setProperty('--window-opacity', `${Math.round(look.opacity * 100)}%`);
  } else {
    root.removeAttribute('data-window-translucent');
    root.style.removeProperty('--window-opacity');
  }

  windowLook.setState({ look });
};

export const useWindowLookSync = () => {
  const bridge = useDesktopBridge();

  useLayoutEffect(() => {
    const stop = bridge?.onWindowLook((look) => {
      if (z.validate(WindowLookSchema, look)) apply(look);
    });

    bridge?.requestWindowLook();

    return () => {
      stop?.();
    };
  }, [bridge]);
};

export const useWindowLook = () => useStore(windowLook, (state) => state.look);

export const changeWindowLook = (look: WindowLook) => {
  apply(look);
  desktopBridge()?.setWindowLook?.(look);
};

export const useCanChangeWindowLook = () => Boolean(useDesktopBridge()?.setWindowLook);
