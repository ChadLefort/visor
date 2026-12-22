import { basename } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { ADDRESSES } from '@visor/cli-shared/app/view';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import { removeStale, staleLabel } from '@visor/cli-shared/features/worktrees/overview';
import type { StaleRoutes, WorktreesOverview } from '@visor/cli-shared/features/worktrees/overview';
import { ensureProxy, PROXY_DASHBOARD, stopProxy } from '@visor/cli-shared/managed/proxy/proxy';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { usePerform } from './useRuns';
import type { Run } from './useRuns';
import { counted } from './words';

const STALE_REASONS: Record<StaleRoutes['reason'], (stale: StaleRoutes, repo: string) => string> = {
  stale: ({ workspace }) =>
    `Nothing serves these names any more. What wrote them in ${workspace} has stopped.`,
  gone: ({ workspace }) => `${workspace} is gone, so nothing uses these names.`,
  unknown: (_, repo) =>
    `No worktree of ${basename(repo)} uses these names, and they don't say which one wrote them. A removed worktree may have left them, or another repository's worktree that hasn't started since may use them.`,
};

const urlsText = (hosts: readonly string[]) => hosts.map((host) => `http://${host}`).join('\n');

const useProxyMoves = () => {
  const { run } = useApp().managed.docker;
  const perform = usePerform();

  const start: Move = {
    key: 's',
    label: 'Turn on',
    run: () =>
      perform({
        id: ADDRESSES,
        doing: 'Turning on...',
        act: async () => {
          await ensureProxy(run);

          return { done: 'Local addresses are on' };
        },
      }),
  };

  const stop: Move = {
    key: 's',
    label: 'Turn off',
    run: () =>
      showPopup(
        <Ask
          title="Turn off local addresses?"
          body="Every worktree loses its .localhost names until you turn them on again. Their services keep running on their ports."
          yes="Turn off"
          danger
          onYes={() =>
            perform({
              id: ADDRESSES,
              doing: 'Turning off...',
              act: async () => {
                await stopProxy(run);

                return { done: 'Local addresses are off' };
              },
            })
          }
        />,
      ),
  };

  const restart: Move = {
    key: 'R',
    label: 'Restart',
    run: () =>
      perform({
        id: ADDRESSES,
        doing: 'Restarting...',
        act: async () => {
          await stopProxy(run);
          await ensureProxy(run);

          return { done: 'Restarted the proxy' };
        },
      }),
  };

  return { start, stop, restart };
};

const useStaleRow = () => {
  const hex = useHex();
  const { config, managed } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const perform = usePerform();

  return (stale: StaleRoutes): PageRow => {
    const remove = () =>
      showPopup(
        <Ask
          title="Remove these names?"
          body={`${STALE_REASONS[stale.reason](stale, repo)}\n\n${urlsText(stale.hosts)}`}
          yes="Remove them"
          danger
          onYes={() =>
            perform({
              id: ADDRESSES,
              doing: 'Removing old names...',
              act: async () => {
                await removeStale(managed, repo, worktreesRoot, stale);

                return { done: 'Removed the old names' };
              },
            })
          }
        />,
      );

    return {
      id: `stale ${stale.key}`,
      start: <RowName icon={icons.warning} color={hex.warn} label={staleLabel(stale)} />,
      inside: <Says text={urlsText(stale.hosts)} />,
      moves: [{ key: 'x', label: 'Remove', run: remove }],
    };
  };
};

const stateText = ({ proxy, worktrees, others }: WorktreesOverview) => {
  if (proxy === 'no-docker') return "Docker isn't running";

  if (proxy !== 'running') return 'Off';

  const served = worktrees.flatMap(({ services }) =>
    services.filter(({ host, server }) => host && server),
  );

  return `On, ${counted(served.length + others.flatMap(({ hosts }) => hosts).length, 'name')}`;
};

type AddressRowOptions = { overview: WorktreesOverview; run?: Run; opened: boolean };

export const useAddressRow = () => {
  const hex = useHex();
  const browse = useBrowse();
  const { start, stop, restart } = useProxyMoves();
  const staleRow = useStaleRow();

  return ({ overview, run, opened }: AddressRowOptions): PageRow => {
    const { proxy, others, stale } = overview;
    const on = proxy === 'running';
    const moves = on ? [stop, restart] : [start];

    return {
      id: ADDRESSES,
      start: (
        <RowName
          icon={icons.globe}
          color={on ? hex.blue : hex.muted}
          label="Local addresses"
          rest={run?.doing ?? stateText(overview)}
        />
      ),
      opened: opened || run?.failure !== undefined,
      moves: run?.doing ? [] : moves,
      rows: [
        {
          id: 'about',
          start: (
            <Says
              text={
                run?.failure?.message ??
                "A proxy in Docker gives each worktree's services their own .localhost name."
              }
              failed={run?.failure !== undefined}
            />
          ),
        },
        ...(on
          ? [
              {
                id: 'dashboard',
                start: <RowName icon={icons.gauge} color={hex.blue} label="Dashboard" />,
                end: <Says text={PROXY_DASHBOARD} />,
                run: () => browse(PROXY_DASHBOARD),
              },
            ]
          : []),
        ...others.map(({ key, workspace, hosts }) => ({
          id: `other ${key}`,
          start: (
            <RowName
              icon={icons.worktree}
              color={hex.muted}
              label={basename(workspace ?? key)}
              rest="another repository"
            />
          ),
          rows: hosts.map((host) => ({
            id: `other ${key} ${host}`,
            start: <RowName icon={icons.globe} color={hex.blue} label={host} />,
            run: () => browse(`http://${host}`),
          })),
        })),
        ...stale.map(staleRow),
      ],
    };
  };
};
