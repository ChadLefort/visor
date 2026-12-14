import { useRouter } from '@tanstack/react-router';
import { runCommand } from '@visor/ui/commands/registry';
import { setDesktopKeys } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';

import { setHostSwitching } from '~/web/instances/useInstances';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';

export const useDesktopMenu = () => {
  const router = useRouter();
  const bridge = useDesktopBridge();

  useEffect(() => {
    // The menus take every ⌘ key, so key hints show them as the menus do.
    setDesktopKeys(Boolean(bridge));

    const stopMenu = bridge?.onMenu((action) => {
      if ('command' in action) {
        runCommand(action.command);

        return;
      }

      void router.navigate({ to: action.go });
    });

    const stopSwitch = bridge?.onSwitchStatus?.((status) => {
      if (status.kind === 'switching') setHostSwitching({ url: status.url, name: status.name });
      else if (status.kind === 'idle') setHostSwitching(null);
      else {
        setHostSwitching(null);
        toast.warning(`${status.name} isn't answering.`);
      }
    });

    return () => {
      stopMenu?.();
      stopSwitch?.();
      setHostSwitching(null);
    };
  }, [router, bridge]);
};
