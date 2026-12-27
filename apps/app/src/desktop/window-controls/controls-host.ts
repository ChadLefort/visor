import * as z from 'zod/mini';

import { windowControlsDelivery } from './controls-page';
import { WindowDragSchema } from './window-drag';
import type { createWindowDrag } from './window-drag';

const WindowControlSchema = z.enum(['ready', 'minimize', 'maximize', 'close', 'fullscreen']);

export type WindowControl = z.infer<typeof WindowControlSchema>;

const MessageSchema = z.union([
  z.object({ token: z.string(), control: WindowControlSchema }),
  z.object({ token: z.string(), drag: WindowDragSchema }),
]);

type ControlledWindow = {
  minimize: () => void;
  maximize: () => void;
  unmaximize: () => void;
  isMaximized: () => boolean;
  setFullScreen: (enabled: boolean) => void;
  isFullScreen: () => boolean;
  requestClose: () => void;
  on: (event: 'resize' | 'focus' | 'blur', listener: () => void) => void;
};

type ControlsOptions = {
  window: ControlledWindow;
  token: string;
  execute: (script: string) => void;
  drag?: ReturnType<typeof createWindowDrag>;
};

export const createWindowControls = ({ window, token, execute, drag }: ControlsOptions) => {
  let active = true;

  const show = () => {
    const maximized = window.isMaximized();

    execute(
      windowControlsDelivery({ maximized, fills: maximized || window.isFullScreen(), active }),
    );
  };

  const resize = () => {
    if (window.isFullScreen()) window.setFullScreen(false);
    else if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  };

  const actions: Record<WindowControl, () => void> = {
    ready: show,
    minimize: () => window.minimize(),
    maximize: resize,
    close: () => window.requestClose(),
    fullscreen: () => window.setFullScreen(!window.isFullScreen()),
  };

  const focused = (next: boolean) => () => {
    active = next;
    show();
  };

  window.on('resize', show);
  window.on('focus', focused(true));
  window.on('blur', focused(false));

  return (detail: unknown) => {
    const message = MessageSchema.safeParse(detail).data;

    if (message?.token !== token) return false;

    if ('drag' in message) drag?.(message.drag);
    else actions[message.control]();

    return true;
  };
};
