import { toast } from '@visor/ui/toast';
import type { FC, ReactNode } from 'react';

import { LinkOpener } from '@/web/shared/markdown/link-opener';

import { switchInstance, useListedInstances } from './useInstances';

/**
 * A link to another linked instance, like a report's "Open it on Studio", switches to it the way the
 * switcher does, so the installed app shows it in its frame and the desktop window loads it as a
 * switch, rather than the browser opening it as another site.
 */
export const InstanceLinks: FC<{ children: ReactNode }> = ({ children }) => {
  const instances = useListedInstances();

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
