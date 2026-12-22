import type { MouseEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { press } from '@visor/cli-shared/components/press';
import { useToast } from '@visor/cli-shared/components/Toast';

import { useRun } from '../conversation/useRun';

export const useBrowse = () => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();

  return (target: string) =>
    run(async () => {
      await chats.browse(target);
      toast('Opened in browser', 'info');
    });
};

export const useLinkPress = () => {
  const renderer = useRenderer();
  const browse = useBrowse();

  return (event: MouseEvent) => {
    const url = renderer.getLinkAt(event.x, event.y);

    if (url) press(() => browse(url))(event);
  };
};
