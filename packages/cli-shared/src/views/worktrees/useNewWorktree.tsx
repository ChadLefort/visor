import { join } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { useToast } from '@visor/cli-shared/components/Toast';
import { rebuildAfterInstall } from '@visor/cli-shared/features/env-tools/fresh';
import { executeWorktreeCreate, getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import type { WorktreesOverview } from '@visor/cli-shared/features/worktrees/overview';
import { startInContainer } from '@visor/cli-shared/features/worktrees/runs';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useEffect, useRef } from 'react';

import { NewWorktree } from './NewWorktree';
import type { WorktreeSource } from './NewWorktree';
import { RunsInPicker } from './pickers';
import { useOpenShell } from './useOpenShell';
import { usePerform } from './useRuns';
import { pickServices } from './useWorktreeMoves';

type NewWorktreeOptions = {
  overview: WorktreesOverview;
  fromCommand: ViewParams['worktrees']['create'];
  onMade: (path: string) => void;
};

export const useNewWorktree = ({ overview, fromCommand, onMade }: NewWorktreeOptions) => {
  const { definition, config, managed } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const perform = usePerform();
  const openShell = useOpenShell();
  const { toast } = useToast();
  const shown = useRef(true);

  useEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );

  const make = ({ name, ref, scope }: WorktreeSource, profile?: string) => {
    const path = join(worktreesRoot, name);

    perform({
      id: path,
      doing: 'Creating it and installing packages...',
      act: async () => {
        const { success, error } = await executeWorktreeCreate({
          repo,
          worktreesRoot,
          name,
          selectedRef: ref,
          scope,
          postInstall: rebuildAfterInstall(definition.maintenance),
        });

        if (!success) throw new Error(error);

        return { done: `Created ${name}` };
      },
      next: () => {
        if (!fromCommand && !profile) onMade(path);
        else if (shown.current) openShell(path, profile);
        else if (profile) toast(`You left Worktrees, so ${profile} wasn't started`, 'info');
      },
    });
  };

  const makeInContainer = ({ name, ref, scope }: WorktreeSource, services: string[]) => {
    const path = join(worktreesRoot, name);

    perform({
      id: path,
      doing: 'Building its container, which can take minutes...',
      act: async () => ({
        ...(await startInContainer(managed, {
          repo,
          worktree: { name, path, branch: name, mode: 'new' },
          services,
          baseRef: scope === 'origin' ? `origin/${ref}` : ref,
        })),
        done: `Created ${name} in a dev container`,
      }),
    });
  };

  const setUp = (source: WorktreeSource) => {
    const profile = fromCommand?.autoStartProfile;

    if (profile) return make(source, profile);

    showPopup(
      <RunsInPicker
        name={source.name}
        configPath={repo}
        profiles={definition.worktree?.profiles?.(config)}
        onHost={(chosen) => make(source, chosen)}
        onContainer={() =>
          pickServices(overview.catalog, (services) => makeInContainer(source, services))
        }
      />,
    );
  };

  return (
    <NewWorktree taken={new Set(overview.worktrees.map(({ branch }) => branch))} onChosen={setUp} />
  );
};
