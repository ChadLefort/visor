import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { executeWorktreeCreate } from '@visor/cli-shared/features/worktrees/git';
import type { Result } from '@visor/cli-shared/types/result';
import { useEffect, useEffectEvent, useState } from 'react';

export type CreateWorktreeStepProps = {
  repo: string;
  worktreesRoot: string;
  name: string;
  selectedRef: string;
  scope: 'local' | 'origin';
  postInstall?: (target: string) => Promise<Result>;
  onDone: (targetPath: string) => void;
  onError: (msg: string) => void;
};

export const CreateWorktreeStep = ({
  repo,
  worktreesRoot,
  name,
  selectedRef,
  scope,
  postInstall,
  onDone,
  onError,
}: CreateWorktreeStepProps) => {
  const [phase, setPhase] = useState<'creating' | 'installing'>('creating');

  // Parents pass fresh callbacks on every render; a re-render must not start a second `git worktree add`.
  const finish = useEffectEvent((result: Awaited<ReturnType<typeof executeWorktreeCreate>>) => {
    if (result.success && result.targetPath) onDone(result.targetPath);
    else onError(result.error || 'Failed to create worktree');
  });

  const install = useEffectEvent(
    (target: string) =>
      postInstall?.(target) ?? Promise.resolve({ ok: true as const, data: undefined }),
  );

  useEffect(() => {
    void executeWorktreeCreate({
      repo,
      worktreesRoot,
      name,
      selectedRef,
      scope,
      postInstall: install,
      onPhase: (next) => {
        if (next === 'installing') setPhase('installing');
      },
    }).then(finish);
  }, [name, repo, scope, selectedRef, worktreesRoot]);

  if (phase === 'installing') {
    return <PaneLoader label="Installing node modules..." />;
  }

  return <PaneLoader label={`Creating worktree "${name}"...`} />;
};
