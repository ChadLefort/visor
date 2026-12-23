import { useApp } from '@visor/cli-shared/app/context';
import { succeed } from '@visor/cli-shared/cli/output';
import { openWorkspace } from '@visor/cli-shared/cli/workspace';
import { useExit } from '@visor/cli-shared/hooks/useExit';

export const useOpenShell = () => {
  const { worktree } = useApp().definition;
  const exit = useExit();

  return (path: string, profile?: string) =>
    void exit({
      run: async () => {
        await openWorkspace(
          path,
          profile === undefined ? undefined : worktree?.startCommand?.(profile),
        );

        return succeed(`Opened ${path}`);
      },
    });
};
