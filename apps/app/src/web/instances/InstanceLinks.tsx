import { isMac } from '@visor/ui/keys/keymap';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC, ReactNode } from 'react';

import { desktopBridge } from '~/web/shared/desktop-bridge';
import { LinkOpener } from '~/web/shared/markdown/link-opener';

import { switchInstance, useListedInstances } from './useInstances';

const DIGIT = /^Digit([1-9])$/;

const instanceIndex = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.shiftKey || !event.altKey) return undefined;

  const primary = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;

  if (!primary) return undefined;

  const match = DIGIT.exec(event.code);

  return match ? Number(match[1]) - 1 : undefined;
};

export const InstanceLinks: FC<{ children: ReactNode }> = ({ children }) => {
  const instances = useListedInstances();

  useEffect(() => {
    if (desktopBridge() || instances.length < 2) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const index = instanceIndex(event);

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
  }, [instances]);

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
