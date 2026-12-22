import { join } from 'node:path';

import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { View } from '@visor/cli-shared/app/view';
import { formatDuration } from '@visor/cli-shared/cli/history';
import { errorMessage } from '@visor/cli-shared/error-message';
import {
  hasDevcontainerConfig,
  listDevWorktrees,
  runningServices,
} from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { DevWorktree, Stage } from '@visor/cli-shared/features/dev-containers/dev-containers';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { splitFailure } from '@visor/cli-shared/managed/containers/failure';
import type { Failure } from '@visor/cli-shared/managed/containers/failure';
import type { ManagedService } from '@visor/shared/cli/managed-services';
import { useEffect, useEffectEvent } from 'react';

import { HOME_WORKTREES_KEY } from '../home/home-data';
import { performAction, stagesFor } from './actions';
import type { DevContainerAction } from './actions';

type DevContainerStep =
  | 'loading'
  | 'no-docker'
  | 'load-error'
  | 'pick'
  | 'create'
  | 'elsewhere'
  | 'services'
  | 'generic-config'
  | 'running'
  | 'manage'
  | 'confirm-remove'
  | 'removed'
  | 'failed';

export const NEW_WORKTREE = 'new';

export const ALL_SERVICES = 'all';

const initialState = {
  step: 'loading' as DevContainerStep,
  worktrees: [] as DevWorktree[],
  catalog: [] as ManagedService[],
  selected: undefined as DevWorktree | undefined,
  baseRef: '',
  services: [] as string[],
  action: undefined as DevContainerAction | undefined,
  stages: [] as Stage[],
  stage: undefined as Stage | undefined,
  startedAt: 0,
  notes: [] as string[],
  flash: '',
  failure: undefined as Failure | undefined,
  loadError: '',
};

const flashFor = (action: DevContainerAction, elapsed: number) => {
  switch (action.kind) {
    case 'start':
      return `Started in ${formatDuration(elapsed)}.`;
    case 'restart':
      return `Restarted in ${formatDuration(elapsed)}.`;
    case 'stop':
      return 'Stopped. Its containers and data stay for the next start.';
    case 'remove':
      return '';
  }
};

type UseDevContainersOptions = {
  onBack: () => void;
  onNavigate: (view: View) => void;
};

export const useDevContainers = ({ onBack, onNavigate }: UseDevContainersOptions) => {
  const { config, managed } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const client = useQueryClient();
  const [state, update] = usePatchState(initialState);

  const load = async () => {
    update({ step: 'loading' });

    if (!(await managed.docker.ready())) return update({ step: 'no-docker' });

    try {
      const [worktrees, catalog] = await Promise.all([
        listDevWorktrees(managed, repo, worktreesRoot),
        managed.services(repo),
      ]);

      update({ step: 'pick', worktrees, catalog });
    } catch (error) {
      update({ step: 'load-error', loadError: errorMessage(error) });
    }
  };

  const loadOnOpen = useEffectEvent(() => void load());

  useEffect(() => loadOnOpen(), []);

  const run = async (action: DevContainerAction, worktree: DevWorktree, baseRef: string) => {
    const job = { repo, worktree, action, baseRef };
    const stages = stagesFor(job);
    const startedAt = Date.now();

    update({
      step: 'running',
      action,
      selected: worktree,
      baseRef,
      stages,
      stage: stages[0],
      startedAt,
      failure: undefined,
    });

    try {
      const started = await performAction(managed, job, (stage) => update({ stage }));
      const worktrees = await listDevWorktrees(managed, repo, worktreesRoot);

      update({
        step: action.kind === 'remove' ? 'removed' : 'manage',
        worktrees,
        selected: worktrees.find((item) => item.path === worktree.path) ?? {
          ...worktree,
          mode: 'container',
        },
        baseRef: '',
        notes: started?.notes ?? [],
        flash: flashFor(action, Date.now() - startedAt),
      });
    } catch (error) {
      // A start that failed after preparing left a container worktree, so a retry only starts it.
      const worktrees = await listDevWorktrees(managed, repo, worktreesRoot).catch(
        () => state.worktrees,
      );

      update({
        step: 'failed',
        failure: splitFailure(error),
        worktrees,
        selected: worktrees.find((item) => item.path === worktree.path) ?? worktree,
      });
    }

    void client.invalidateQueries({ queryKey: HOME_WORKTREES_KEY });
  };

  // A repository without its own config gets visor's generic Node container, so the owner hears it first.
  const confirmServices = async (worktree: DevWorktree, baseRef: string, services: string[]) => {
    const generic =
      worktree.mode !== 'container' &&
      !(await hasDevcontainerConfig(baseRef ? repo : worktree.path)) &&
      !(await managed.ownContainer(repo));

    if (generic) return update({ step: 'generic-config', selected: worktree, baseRef, services });

    await run({ kind: 'start', services }, worktree, baseRef);
  };

  const beginStart = (worktree: DevWorktree, baseRef = '') => {
    if (state.catalog.length > 1) return update({ step: 'services', selected: worktree, baseRef });

    void confirmServices(
      worktree,
      baseRef,
      state.catalog.map(({ id }) => id),
    );
  };

  const choose = (value: string) => {
    if (value === NEW_WORKTREE) return update({ step: 'create' });

    const worktree = state.worktrees.find((item) => item.path === value);

    if (!worktree) return;

    if (worktree.mode === 'host' || worktree.mode === 'vm') {
      return update({ step: 'elsewhere', selected: worktree });
    }

    if (worktree.mode === 'container') {
      return update({ step: 'manage', selected: worktree, flash: '', notes: [] });
    }

    beginStart(worktree);
  };

  const chooseServices = (value: string) => {
    if (!state.selected) return;

    void confirmServices(
      state.selected,
      state.baseRef,
      value === ALL_SERVICES ? state.catalog.map(({ id }) => id) : [value],
    );
  };

  const manage = (value: string) => {
    const worktree = state.selected;

    if (!worktree) return;

    if (value === 'start') return beginStart(worktree);

    if (value === 'restart') {
      return void run(
        { kind: 'restart', services: runningServices(worktree.status) },
        worktree,
        '',
      );
    }

    if (value === 'stop') return void run({ kind: 'stop' }, worktree, '');

    if (value === 'remove') update({ step: 'confirm-remove' });
  };

  return {
    state,
    repo,
    worktreesRoot,
    load,
    choose,
    chooseServices,
    manage,
    toPick: () => update({ step: 'pick' }),
    toManage: () => update({ step: 'manage' }),
    created: ({ name, baseRef }: { name: string; baseRef: string }) =>
      beginStart({ name, path: join(worktreesRoot, name), branch: name, mode: 'new' }, baseRef),
    startGeneric: () => {
      if (state.selected) {
        void run({ kind: 'start', services: state.services }, state.selected, state.baseRef);
      }
    },
    remove: () => {
      if (state.selected) void run({ kind: 'remove' }, state.selected, '');
    },
    retry: () => {
      if (state.action && state.selected) void run(state.action, state.selected, state.baseRef);
    },
    removeWorktree: () => onNavigate({ name: 'worktree-remove' }),
    onBack,
  };
};

export type DevContainersController = ReturnType<typeof useDevContainers>;
