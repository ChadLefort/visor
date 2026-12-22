import { createContext, use } from 'react';

const OpenKeysContext = createContext<(() => void) | null>(null);

export const OpenKeysProvider = OpenKeysContext.Provider;

export const useOpenKeys = () => {
  const openKeys = use(OpenKeysContext);

  if (!openKeys) throw new Error('useOpenKeys() needs an OpenKeysProvider.');

  return openKeys;
};
