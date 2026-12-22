import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import type { RoutedWorktree, ServiceRoute } from '@visor/cli-shared/features/worktrees/overview';
import {
  removeWithServices,
  restartServices,
  startBeside,
  startInContainer,
  startServices,
} from '@visor/cli-shared/features/worktrees/runs';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import { showPopup } from '@visor/cli-shared/popup/page-popups';

import { RunsInPicker, ServicesPicker } from './pickers';
import { RemoveWorktree } from './RemoveWorktree';
import { useOpenShell } from './useOpenShell';
import { usePerform, useRuns } from './useRuns';

export const pickServices = (services: string[], begin: (services: string[]) => void) => {
  if (services.length > 1) showPopup(<ServicesPicker services={services} onPick={begin} />);
  else begin(services);
};

type Begin = (worktree: RoutedWorktree, services: string[]) => void;

const askWhere = (worktree: RoutedWorktree, onHost: () => void, onContainer: () => void) =>
  showPopup(
    <RunsInPicker
      name={worktree.name}
      configPath={worktree.path}
      onHost={onHost}
      onContainer={onContainer}
    />,
  );

const useStarts = () => {
  const { config, managed } = useApp();
  const { repo } = getWorktreePaths(config);
  const { toast } = useToast();
  const perform = usePerform();
  const runs = useRuns();

  const begin: Begin = (worktree, services) =>
    perform({
      id: worktree.path,
      doing: 'Starting...',
      act: async () => ({
        ...(await startServices(managed, repo, { worktree, services })),
        done: `Started ${worktree.name}`,
      }),
    });

  const beginInContainer: Begin = (worktree, services) =>
    perform({
      id: worktree.path,
      doing: 'Building its container, which can take minutes...',
      act: async () => ({
        ...(await startInContainer(managed, { repo, worktree, services })),
        done: `Started ${worktree.name}`,
      }),
    });

  const pickThen = (worktree: RoutedWorktree, start: Begin) => {
    const free = worktree.services
      .filter(({ server }) => server !== 'terminal')
      .map(({ service }) => service);

    if (worktree.services.length && !free.length) {
      return toast(`Terminals already run every service of ${worktree.name}`, 'info');
    }

    const before = runs[worktree.path]?.stopped?.filter((service) => free.includes(service));

    if (before?.length) start(worktree, before);
    else pickServices(free, (services) => start(worktree, services));
  };

  const start = (worktree: RoutedWorktree) => {
    if (worktree.mode !== 'new') return pickThen(worktree, begin);

    askWhere(
      worktree,
      () => pickThen(worktree, begin),
      () => pickThen(worktree, beginInContainer),
    );
  };

  const startOne = (worktree: RoutedWorktree, service: string) => {
    if (worktree.mode === 'new') {
      return askWhere(
        worktree,
        () => begin(worktree, [service]),
        () => beginInContainer(worktree, [service]),
      );
    }

    perform({
      id: worktree.path,
      doing: `Starting ${service}...`,
      act: async () => ({
        ...(await startBeside(managed, repo, { worktree, services: [service] })),
        done: `Started ${service}`,
      }),
    });
  };

  return { start, startOne };
};

const useStops = () => {
  const { config, managed } = useApp();
  const { repo } = getWorktreePaths(config);
  const perform = usePerform();

  const stop = (worktree: RoutedWorktree) => {
    const { path, name, running } = worktree;

    perform({
      id: path,
      doing: 'Stopping...',
      act: async () => {
        await managed.stop(path);

        return { done: `Stopped ${name}`, stopped: running };
      },
    });
  };

  const stopOne = ({ path }: RoutedWorktree, service: string) =>
    perform({
      id: path,
      doing: `Stopping ${service}...`,
      act: async () => {
        await managed.stop(path, [service]);

        return { done: `Stopped ${service}` };
      },
    });

  const restart = (worktree: RoutedWorktree) =>
    perform({
      id: worktree.path,
      doing: 'Restarting...',
      act: async () => ({
        ...(await restartServices(managed, { worktree, services: worktree.running })),
        done: `Restarted ${worktree.name}`,
      }),
    });

  const removeContainer = ({ path, name }: RoutedWorktree) =>
    perform({
      id: path,
      doing: 'Removing its dev container...',
      act: async () => {
        await managed.remove(path);

        return { done: `Removed the dev container of ${name}` };
      },
    });

  const remove = (worktree: RoutedWorktree) =>
    showPopup(
      <RemoveWorktree
        worktree={worktree}
        onRemoveContainer={() => removeContainer(worktree)}
        onRemove={(how) =>
          perform({
            id: worktree.path,
            doing: 'Removing...',
            act: async () => ({
              done: await removeWithServices(managed, { repo, worktree, ...how }),
            }),
          })
        }
      />,
    );

  return { stop, stopOne, restart, remove };
};

export const useWorktreeMoves = () => {
  const { repo } = getWorktreePaths(useApp().config);
  const openView = useOpenView();
  const openShell = useOpenShell();
  const { start, startOne } = useStarts();
  const { stop, stopOne, restart, remove } = useStops();

  const worktreeMoves = (worktree: RoutedWorktree, ticket?: string): Move[] => {
    const { path, branch, mode, running, error } = worktree;
    const up = running.length > 0;

    const move = (key: string, label: string, run: () => void, offered = true) =>
      offered ? [{ key, label, run }] : [];

    return [
      ...move('s', 'Start services', () => start(worktree), !up),
      ...move('s', 'Stop services', () => stop(worktree), up),
      ...move('S', 'Stop services', () => stop(worktree), error !== undefined),
      ...move('R', 'Restart', () => restart(worktree), up && mode === 'container'),
      ...move('c', 'Chat here', () =>
        openView({
          name: 'chat',
          fromMenu: true,
          about: { place: { path, label: branch }, ticket: ticket ? { key: ticket } : undefined },
        }),
      ),
      ...move('t', 'Shell here', () => openShell(path)),
      ...move('x', 'Remove', () => remove(worktree), path !== repo),
    ];
  };

  const serviceMoves = (worktree: RoutedWorktree, { service, server }: ServiceRoute): Move[] => {
    if (!server) {
      return [{ key: 's', label: `Start ${service}`, run: () => startOne(worktree, service) }];
    }

    return server === 'managed' && worktree.mode !== 'container'
      ? [{ key: 's', label: `Stop ${service}`, run: () => stopOne(worktree, service) }]
      : [];
  };

  return { worktreeMoves, serviceMoves };
};
