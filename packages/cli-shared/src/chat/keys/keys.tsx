import type { KeyEvent } from '@opentui/core';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import type { ChatPane } from '../screen/store';

export type KeyHandler = (event: KeyEvent) => boolean;

type KeyOwner = ChatPane | 'overlay' | 'conversation';

const createPaneKeys = () => {
  const handlers = new Map<KeyOwner, KeyHandler>();

  return {
    register: (owner: KeyOwner, handler: KeyHandler) => {
      handlers.set(owner, handler);

      return () => {
        if (handlers.get(owner) === handler) handlers.delete(owner);
      };
    },
    press: (owner: KeyOwner, event: KeyEvent) => handlers.get(owner)?.(event) ?? false,
  };
};

const PaneKeysContext = createContext<ReturnType<typeof createPaneKeys> | null>(null);

export const PaneKeysProvider = ({ children }: { children: ReactNode }) => {
  const [keys] = useState(createPaneKeys);

  return <PaneKeysContext.Provider value={keys}>{children}</PaneKeysContext.Provider>;
};

export const usePressPane = () => {
  const keys = use(PaneKeysContext);

  if (!keys) throw new Error('usePressPane() needs a PaneKeysProvider.');

  return keys.press;
};

export const usePaneKeys = (owner: KeyOwner, handler: KeyHandler) => {
  const keys = use(PaneKeysContext);

  useEffect(() => keys?.register(owner, handler), [keys, owner, handler]);
};
