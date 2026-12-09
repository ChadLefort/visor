import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import {
  loadProxy,
  restartProxy,
  startWorktree,
} from '@visor/cli-shared/features/proxy/proxy-routes';
import type {
  OrphanRoutes,
  ProxyOverview,
  RoutedWorktree,
} from '@visor/cli-shared/features/proxy/proxy-routes';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { ensureProxy, removeRouteFile, stopProxy } from '@visor/cli-shared/managed/proxy/proxy';
import { openInBrowser } from '@visor/cli-shared/process/shell';
import { useEffect, useEffectEvent } from 'react';

type ProxyStep =
  | 'loading'
  | 'no-docker'
  | 'load-error'
  | 'overview'
  | 'busy'
  | 'confirm-stop'
  | 'worktree'
  | 'confirm-orphan';

const initialState = {
  step: 'loading' as ProxyStep,
  overview: undefined as ProxyOverview | undefined,
  selected: '',
  orphan: undefined as OrphanRoutes | undefined,
  busy: '',
  flash: '',
  error: '',
  loadError: '',
  ran: {} as Record<string, string[]>,
};

type Outcome = { flash: string; error: string };

const useProxyState = () => {
  const { config, managed } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const client = useQueryClient();
  const [state, update] = usePatchState(initialState);

  const refresh = async (step: ProxyStep, outcome: Outcome) => {
    try {
      const overview = await loadProxy(managed, repo, worktreesRoot);

      update((current) => ({
        ...outcome,
        step,
        overview,
        ran: {
          ...current.ran,
          ...Object.fromEntries(
            overview.worktrees.flatMap(({ path, services }) =>
              services.length ? [[path, services]] : [],
            ),
          ),
        },
      }));
    } catch (error) {
      update({ step: 'load-error', loadError: errorMessage(error) });
    }
  };

  const load = async () => {
    update({ step: 'loading', flash: '', error: '' });

    if (!(await managed.docker.ready())) return update({ step: 'no-docker' });

    await refresh('overview', { flash: '', error: '' });
  };

  const loadOnOpen = useEffectEvent(() => void load());

  useEffect(() => loadOnOpen(), []);

  const perform = async (
    busy: string,
    action: () => Promise<unknown>,
    done: string,
    step: ProxyStep = 'overview',
  ) => {
    update({ step: 'busy', busy, flash: '', error: '' });

    const outcome = await action().then(
      () => ({ flash: done, error: '' }),
      (error: unknown) => ({ flash: '', error: errorMessage(error) }),
    );

    await refresh(step, outcome);
    void client.invalidateQueries({ queryKey: ['home', 'worktrees'] });
  };

  return { managed, repo, state, update, load, perform };
};

export const useProxy = ({ onBack }: { onBack: () => void }) => {
  const { managed, repo, state, update, load, perform } = useProxyState();
  const { toast } = useToast();

  const open = async (url: string) => {
    if (await openInBrowser(url)) toast('Opened in browser', 'info');
    else toast(`Could not open ${url}`, 'error');
  };

  const run = managed.docker.run;

  const selected = state.overview?.worktrees.find(({ path }) => path === state.selected);

  const startSelected = (worktree: RoutedWorktree) =>
    perform(
      `Starting ${worktree.name}...`,
      async () =>
        startWorktree(
          managed,
          repo,
          worktree,
          state.ran[worktree.path] ?? (await managed.services(repo)).map(({ id }) => id),
        ),
      `Started ${worktree.name}.`,
      'worktree',
    );

  return {
    state,
    repo,
    selected,
    load,
    onBack,
    open: (url: string) => void open(url),
    toOverview: () => update({ step: 'overview', flash: '', error: '' }),
    startProxy: () =>
      void perform('Starting the proxy...', () => ensureProxy(run), 'Proxy running.'),
    confirmStopProxy: () => update({ step: 'confirm-stop' }),
    stopProxy: () =>
      void perform(
        'Stopping the proxy...',
        () => stopProxy(run),
        'Proxy stopped. Worktrees have no .localhost names until it starts.',
      ),
    restartProxy: () =>
      void perform('Restarting the proxy...', () => restartProxy(managed), 'Proxy restarted.'),
    chooseWorktree: (path: string) =>
      update({ step: 'worktree', selected: path, flash: '', error: '' }),
    startWorktree: () => {
      if (selected) void startSelected(selected);
    },
    stopWorktree: () => {
      if (!selected) return;

      void perform(
        `Stopping ${selected.name}...`,
        () => managed.stop(selected.path),
        `Stopped ${selected.name}.`,
        'worktree',
      );
    },
    chooseOrphan: (orphan: OrphanRoutes) =>
      update({ step: 'confirm-orphan', orphan, flash: '', error: '' }),
    removeOrphan: () => {
      if (!state.orphan) return;

      const { key } = state.orphan;

      void perform('Removing the routes...', () => removeRouteFile(key), 'Removed the routes.');
    },
  };
};

export type ProxyController = ReturnType<typeof useProxy>;
