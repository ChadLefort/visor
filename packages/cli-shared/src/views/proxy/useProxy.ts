import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { runningServices } from '@visor/cli-shared/features/dev-containers/dev-containers';
import {
  loadProxy,
  removeStale,
  restartProxy,
  startWorktree,
} from '@visor/cli-shared/features/proxy/proxy-routes';
import type {
  ProxyOverview,
  RoutedWorktree,
  ServiceRoute,
  StaleRoutes,
} from '@visor/cli-shared/features/proxy/proxy-routes';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { ensureProxy, stopProxy } from '@visor/cli-shared/managed/proxy/proxy';
import { openInBrowser } from '@visor/cli-shared/process/shell';
import { useEffect, useEffectEvent } from 'react';

import { HOME_WORKTREES_KEY } from '../home/home-data';

type ProxyStep =
  | 'loading'
  | 'no-docker'
  | 'load-error'
  | 'overview'
  | 'busy'
  | 'confirm-stop'
  | 'worktree'
  | 'service'
  | 'confirm-orphan';

const initialState = {
  step: 'loading' as ProxyStep,
  overview: undefined as ProxyOverview | undefined,
  selected: '',
  service: '',
  orphan: undefined as StaleRoutes | undefined,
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
            overview.worktrees.flatMap(({ path, running }) =>
              running.length ? [[path, running]] : [],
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
    void client.invalidateQueries({ queryKey: HOME_WORKTREES_KEY });
  };

  return { managed, repo, worktreesRoot, state, update, load, perform };
};

type ProxyState = ReturnType<typeof useProxyState>;

const proxyActions = ({
  managed,
  update,
  perform,
}: Pick<ProxyState, 'managed' | 'update' | 'perform'>) => {
  const run = managed.docker.run;

  return {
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
  };
};

const worktreeActions = (
  { managed, repo, state, update, perform }: Omit<ProxyState, 'load' | 'worktreesRoot'>,
  selected: RoutedWorktree | undefined,
  selectedService: ServiceRoute | undefined,
) => {
  const startSelected = (worktree: RoutedWorktree) =>
    perform(
      `Starting ${worktree.name}...`,
      async () => {
        const terminal = new Set(
          worktree.services.flatMap(({ service, server }) =>
            server === 'terminal' ? [service] : [],
          ),
        );

        const wanted = (
          state.ran[worktree.path] ?? (await managed.services(repo)).map(({ id }) => id)
        ).filter((service) => !terminal.has(service));

        if (!wanted.length) throw new Error('Terminal runs serve all of its services.');

        await startWorktree(managed, repo, worktree, wanted);
      },
      `Started ${worktree.name}.`,
      'worktree',
    );

  const changeService = (worktree: RoutedWorktree, service: string, start: boolean) =>
    perform(
      `${start ? 'Starting' : 'Stopping'} ${service}...`,
      () =>
        start
          ? managed
              .status(worktree.path)
              .then((status) =>
                startWorktree(managed, repo, worktree, [...runningServices(status), service]),
              )
          : managed.stop(worktree.path, [service]),
      `${start ? 'Started' : 'Stopped'} ${service}.`,
      'service',
    );

  return {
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
    chooseService: (path: string, service: string) =>
      update({ step: 'service', selected: path, service, flash: '', error: '' }),
    startService: () => {
      if (selected && selectedService) void changeService(selected, selectedService.service, true);
    },
    stopService: () => {
      if (selected && selectedService) void changeService(selected, selectedService.service, false);
    },
  };
};

export const useProxy = ({ onBack }: { onBack: () => void }) => {
  const { managed, repo, worktreesRoot, state, update, load, perform } = useProxyState();
  const { toast } = useToast();

  const open = async (url: string) => {
    if (await openInBrowser(url)) toast('Opened in browser', 'info');
    else toast(`Could not open ${url}`, 'error');
  };

  const selected = state.overview?.worktrees.find(({ path }) => path === state.selected);
  const selectedService = selected?.services.find(({ service }) => service === state.service);

  return {
    state,
    repo,
    selected,
    selectedService,
    load,
    onBack,
    open: (url: string) => void open(url),
    toOverview: () => update({ step: 'overview', flash: '', error: '' }),
    ...proxyActions({ managed, update, perform }),
    ...worktreeActions({ managed, repo, state, update, perform }, selected, selectedService),
    chooseOrphan: (orphan: StaleRoutes) =>
      update({ step: 'confirm-orphan', orphan, flash: '', error: '' }),
    removeOrphan: () => {
      if (!state.orphan) return;

      const shown = state.orphan;

      void perform(
        'Removing the routes...',
        () => removeStale(managed, repo, worktreesRoot, shown),
        'Removed the routes.',
      );
    },
  };
};

export type ProxyController = ReturnType<typeof useProxy>;
