import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import type { RoutedWorktree, ServiceRoute } from '@visor/cli-shared/features/worktrees/overview';
import { removeWithServices, startBeside } from '@visor/cli-shared/features/worktrees/runs';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import { showPopup } from '@visor/cli-shared/popup/page-popups';

import { ServicesPicker } from './pickers';
import { RemoveWorktree } from './RemoveWorktree';
import { useBegin } from './useBegin';
import { useOpenShell } from './useOpenShell';
import { usePerform, useRuns } from './useRuns';

const pickServices = (services: string[], begin: (services: string[]) => void) => {
  if (services.length > 1) showPopup(<ServicesPicker services={services} onPick={begin} />);
  else begin(services);
};

const useStarts = () => {
  const { managed } = useApp();
  const { toast } = useToast();
  const perform = usePerform();
  const begin = useBegin();
  const runs = useRuns();

  const start = (worktree: RoutedWorktree) => {
    const free = worktree.services
      .filter(({ server }) => server !== 'terminal')
      .map(({ service }) => service);

    if (!free.length) {
      return toast(`Terminals already run every service of ${worktree.name}`, 'info');
    }

    const before = runs[worktree.path]?.stopped?.filter((service) => free.includes(service));

    if (before?.length) begin(worktree, before);
    else pickServices(free, (services) => begin(worktree, services));
  };

  const startOne = ({ path }: RoutedWorktree, service: string) =>
    perform({
      id: path,
      doing: `Starting ${service}...`,
      act: async () => ({
        ...(await startBeside(managed, path, service)),
        done: `Started ${service}`,
      }),
    });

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

  const remove = (worktree: RoutedWorktree) =>
    showPopup(
      <RemoveWorktree
        worktree={worktree}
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

  return { stop, stopOne, remove };
};

export const useWorktreeMoves = () => {
  const { repo } = getWorktreePaths(useApp().config);
  const openView = useOpenView();
  const { openShell, openVmShell } = useOpenShell();
  const { start, startOne } = useStarts();
  const { stop, stopOne, remove } = useStops();

  const worktreeMoves = (worktree: RoutedWorktree, ticket?: string): Move[] => {
    const { path, branch, running, error, mode, unfinished } = worktree;
    const up = running.length > 0;
    const startable = !up && !unfinished && worktree.services.length > 0;

    const move = (key: string, label: string, run: () => void, offered = true) =>
      offered ? [{ key, label, run }] : [];

    return [
      ...move('s', 'Start services', () => start(worktree), startable),
      ...move('s', 'Stop services', () => stop(worktree), up),
      ...move('S', 'Stop services', () => stop(worktree), error !== undefined),
      ...move('c', 'Chat here', () =>
        openView({
          name: 'chat',
          fromMenu: true,
          about: { place: { path, label: branch }, ticket: ticket ? { key: ticket } : undefined },
        }),
      ),
      ...move(
        't',
        'Shell here',
        () => (mode === 'vm' ? openVmShell(path) : openShell(path)),
        !unfinished,
      ),
      ...move('x', 'Remove', () => remove(worktree), path !== repo),
    ];
  };

  const serviceMoves = (worktree: RoutedWorktree, { service, server }: ServiceRoute): Move[] => {
    if (!server) {
      if (worktree.unfinished) return [];

      return [{ key: 's', label: `Start ${service}`, run: () => startOne(worktree, service) }];
    }

    return server === 'managed'
      ? [{ key: 's', label: `Stop ${service}`, run: () => stopOne(worktree, service) }]
      : [];
  };

  return { worktreeMoves, serviceMoves };
};
