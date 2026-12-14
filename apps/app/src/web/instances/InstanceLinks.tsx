import { INSTANCE_SWITCH_LIMIT, instanceSwitchChord } from '@visor/shared/navigation/keybindings';
import { chordMatches, isMac } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC, ReactNode } from 'react';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';
import { LinkOpener } from '~/web/shared/markdown/link-opener';

import { setHostSwitching, switchInstance, useListedInstances } from './useInstances';

const instanceIndex = (event: KeyboardEvent, count: number) => {
  if (event.defaultPrevented) return undefined;

  const mac = isMac();
  const limit = Math.min(count, INSTANCE_SWITCH_LIMIT);

  for (let index = 0; index < limit; index += 1) {
    const chord = instanceSwitchChord(index, mac);

    if (chord && chordMatches(chord, event, mac)) return index;
  }

  return undefined;
};

export const InstanceLinks: FC<{ children: ReactNode }> = ({ children }) => {
  const instances = useListedInstances();
  const bridge = useDesktopBridge();

  useEffect(() => {
    if (!bridge) return;

    const stop = bridge.onSwitchStatus?.((status) => {
      if (status.kind === 'switching') setHostSwitching({ url: status.url, name: status.name });
      else if (status.kind === 'idle') setHostSwitching(null);
      else {
        setHostSwitching(null);
        toast.warning(`${status.name} isn't answering.`);
      }
    });

    return () => {
      stop?.();
      setHostSwitching(null);
    };
  }, [bridge]);

  useEffect(() => {
    if (bridge || instances.length < 2) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const index = instanceIndex(event, instances.length);

      if (index === undefined) return;

      const target = instances[index];

      if (!target || target.current) return;

      event.preventDefault();
      void switchInstance(target.url, undefined, target.name)
        .catch(() => false)
        .then((answered) => {
          if (!answered) toast.warning(`${target.name} isn't answering.`);
        });
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge, instances]);

  const open = (href: string) => {
    const address = URL.parse(href, window.location.href);
    const instance = instances.find((item) => !item.current && item.url === address?.origin);

    if (!address || !instance) return false;

    const page = `${address.pathname}${address.search}${address.hash}`;

    void switchInstance(instance.url, page, instance.name)
      .catch(() => false)
      .then((answered) => {
        if (!answered) toast.warning(`${instance.name} isn't answering.`);
      });

    return true;
  };

  return <LinkOpener value={open}>{children}</LinkOpener>;
};
