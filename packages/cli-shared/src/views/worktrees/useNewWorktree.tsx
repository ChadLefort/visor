import { join } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { useToast } from '@visor/cli-shared/components/Toast';
import { rebuildAfterInstall } from '@visor/cli-shared/features/env-tools/fresh';
import { executeWorktreeCreate, getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import type { WorktreesOverview } from '@visor/cli-shared/features/worktrees/overview';
import { expectOwnVm } from '@visor/cli-shared/managed/vms/vm-workspace';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { hasDevvm } from '@visor/cli-shared/vms/devvm';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';

import { NewWorktree } from './NewWorktree';
import type { WorktreeSource } from './NewWorktree';
import { ProfilePicker, RunsInPicker } from './pickers';
import { useBegin } from './useBegin';
import { useOpenShell, useShown } from './useOpenShell';
import { usePrepareVm } from './usePrepareVm';
import { usePerform } from './useRuns';

type NewWorktreeOptions = {
  overview: WorktreesOverview;
  fromCommand: ViewParams['worktrees']['create'];
  onMade: (path: string) => void;
};

type Made = { name: string; path: string; runtime: WorkspaceRuntime; profile?: string };

const useProfiles = () => {
  const { definition, config } = useApp();
  const profiles = definition.worktree?.profiles?.(config) ?? {};

  return (runtime: WorkspaceRuntime) =>
    runtime === 'vm'
      ? Object.fromEntries(Object.entries(profiles).filter(([, { services }]) => services?.length))
      : profiles;
};

const useArrive = ({ fromCommand, onMade }: Omit<NewWorktreeOptions, 'overview'>) => {
  const { openShell, openVmShell } = useOpenShell();
  const { toast } = useToast();
  const shown = useShown();

  return ({ path, runtime, profile }: Made) => {
    if (!fromCommand && !profile) onMade(path);
    else if (!shown.current) {
      if (profile) toast(`You left Worktrees, so ${profile} wasn't started`, 'info');
    } else if (runtime === 'vm') openVmShell(path);
    else openShell(path, profile);
  };
};

export const useNewWorktree = ({ overview, ...options }: NewWorktreeOptions) => {
  const { definition, config } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const profilesFor = useProfiles();
  const perform = usePerform();
  const begin = useBegin();
  const arrive = useArrive(options);
  const prepareVm = usePrepareVm();

  const setUpVm = ({ profile, ...made }: Made) => {
    const services = profile === undefined ? undefined : profilesFor('vm')[profile]?.services;

    prepareVm({ path: made.path, branch: made.name }, () => {
      if (services) begin(made, services, () => arrive(made));
      else arrive(made);
    });
  };

  const make = (source: WorktreeSource, runtime: WorkspaceRuntime, profile?: string) => {
    const { name, ref, scope } = source;
    const made = { name, path: join(worktreesRoot, name), runtime, profile };

    perform({
      id: made.path,
      doing: runtime === 'vm' ? 'Creating it...' : 'Creating it and installing packages...',
      act: async () => {
        const { success, error } = await executeWorktreeCreate({
          repo,
          worktreesRoot,
          name,
          selectedRef: ref,
          scope,
          runtime,
          postInstall: rebuildAfterInstall(definition.maintenance),
        });

        if (!success) throw new Error(error);

        if (runtime === 'vm') await expectOwnVm(made.path);

        return { done: `Created ${name}` };
      },
      next: () => (runtime === 'vm' ? setUpVm(made) : arrive(made)),
    });
  };

  const setUp = (source: WorktreeSource, runtime: WorkspaceRuntime) => {
    const profile = options.fromCommand?.autoStartProfile;
    const profiles = profilesFor(runtime);

    if (profile || !Object.keys(profiles).length) return make(source, runtime, profile);

    showPopup(
      <ProfilePicker
        name={source.name}
        profiles={profiles}
        onPick={(chosen) => make(source, runtime, chosen)}
      />,
    );
  };

  const choosePlace = (source: WorktreeSource) => {
    if (!hasDevvm()) return setUp(source, 'host');

    showPopup(<RunsInPicker name={source.name} onPick={(runtime) => setUp(source, runtime)} />);
  };

  return (
    <NewWorktree
      taken={new Set(overview.worktrees.map(({ branch }) => branch))}
      onChosen={choosePlace}
    />
  );
};
