import { setDesktopKeys } from '@visor/ui/keys/keymap';
import { useEffect } from 'react';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';

export const useDesktopKeys = () => {
  const desktop = Boolean(useDesktopBridge());

  useEffect(() => setDesktopKeys(desktop), [desktop]);
};
