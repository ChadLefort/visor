import { useRouter } from '@tanstack/react-router';
import { runCommand } from '@visor/ui/commands/registry';
import { setDesktopKeys } from '@visor/ui/keys/keymap';
import { useEffect } from 'react';

import { desktopBridge } from '~/web/shared/desktop-bridge';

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
