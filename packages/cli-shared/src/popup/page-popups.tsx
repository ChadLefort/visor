import { useKeyboard } from '@opentui/react';
import { endKey } from '@visor/cli-shared/navigation/end-key';
import type { KeyHandler } from '@visor/cli-shared/navigation/key-name';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { create } from 'zustand';

import { PopupHostProvider } from './host';

const usePopupStore = create<{ popup?: ReactNode }>()(() => ({}));

export const showPopup = (popup: ReactNode) => usePopupStore.setState({ popup });

export const closePopup = () => usePopupStore.setState({ popup: undefined });

export const isPopupOpen = () => usePopupStore.getState().popup !== undefined;

export const usePopupOpen = () => usePopupStore((state) => state.popup !== undefined);

export const PagePopups = () => {
  const popup = usePopupStore((state) => state.popup);
  const heard = useRef<KeyHandler>(undefined);

  useEffect(() => closePopup, []);

  useKeyboard((event) => {
    if (event.eventType === 'release' || !isPopupOpen()) return;

    endKey(event, () => {
      if (!event.ctrl || event.name !== 'c') return heard.current?.(event) ?? false;

      closePopup();

      return true;
    });
  });

  const listen = (handler: KeyHandler) => {
    heard.current = handler;

    return () => {
      if (heard.current === handler) heard.current = undefined;
    };
  };

  return (
    <PopupHostProvider value={{ vim: true, close: closePopup, listen }}>{popup}</PopupHostProvider>
  );
};
