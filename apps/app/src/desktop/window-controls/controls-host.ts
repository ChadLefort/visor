import * as z from 'zod/mini';

import { windowControlsDelivery } from './controls-page';

const WindowControlSchema = z.enum(['ready', 'minimize', 'maximize', 'close', 'fullscreen']);

export type WindowControl = z.infer<typeof WindowControlSchema>;

const MessageSchema = z.object({ token: z.string(), control: WindowControlSchema });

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
};

export const createWindowControls = ({ window, token, execute }: ControlsOptions) => {
  let active = true;

  const show = () => execute(windowControlsDelivery({ maximized: window.isMaximized(), active }));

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

    actions[message.control]();

    return true;
  };
};
