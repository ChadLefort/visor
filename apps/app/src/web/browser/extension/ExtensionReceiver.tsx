import type { FC } from 'react';

import { useExtensionReceiver } from './useExtensionReceiver';

export const ExtensionReceiver: FC = () => {
  useExtensionReceiver();

  return null;
};
