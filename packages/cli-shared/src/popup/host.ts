import type { KeyHandler } from '@visor/cli-shared/navigation/key-name';
import { createContext, use, useLayoutEffect } from 'react';

type PopupHost = {
  vim: boolean;
  close: () => void;
  listen: (handler: KeyHandler) => () => void;
};

const PopupHostContext = createContext<PopupHost | null>(null);

export const PopupHostProvider = PopupHostContext.Provider;

export const usePopupHost = () => {
  const host = use(PopupHostContext);

  if (!host) throw new Error('usePopupHost() needs a PopupHostProvider.');

  return host;
};

export const usePopupKeys = (handler: KeyHandler) => {
  const { listen } = usePopupHost();

  useLayoutEffect(() => listen(handler), [listen, handler]);
};
