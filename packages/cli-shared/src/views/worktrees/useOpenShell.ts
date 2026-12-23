import { basename } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { succeed } from '@visor/cli-shared/cli/output';
import { openVmWorkspace, openWorkspace } from '@visor/cli-shared/cli/workspace';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useEffect, useRef } from 'react';

import { usePerform } from './useRuns';

export const useShown = () => {
  const shown = useRef(true);

  useEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );

  return shown;
};

export const useOpenShell = () => {
  const { definition, managed } = useApp();
  const exit = useExit();
  const perform = usePerform();
  const shown = useShown();

  const openShell = (path: string, profile?: string) =>
    void exit({
      run: async () => {
        await openWorkspace(
          path,
          profile === undefined ? undefined : definition.worktree?.startCommand?.(profile),
        );

        return succeed(`Opened ${path}`);
      },
    });

  const leaveFor = (path: string, shell: string[]) => {
    if (!shown.current) return "You left Worktrees, so the shell wasn't opened";

    void exit({ run: () => openVmWorkspace(path, shell) });

    return `Opened a shell in ${basename(path)}`;
  };

  const openVmShell = (path: string) =>
    perform({
      id: path,
      doing: 'Opening a shell in its VM...',
      act: async () => ({ done: leaveFor(path, await managed.shell(path)) }),
    });

  return { openShell, openVmShell };
};
