import { basename } from 'node:path';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { headingOf, sharedSections } from '@visor/cli-shared/app/sections';
import { ADDRESSES } from '@visor/cli-shared/app/view';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { githubKey } from '@visor/cli-shared/features/github/queries';
import type {
  RoutedWorktree,
  WorktreesOverview,
} from '@visor/cli-shared/features/worktrees/overview';
import { useWorktreeQueries, WORKTREES_KEY } from '@visor/cli-shared/features/worktrees/queries';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { usePageStore } from '@visor/cli-shared/page/store';
import { usePopupOnArrival } from '@visor/cli-shared/page/usePopupOnArrival';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { outcomeRows } from './outcome-rows';
import { useAddressRow } from './useAddressRow';
import { useBranchPulls } from './useBranchPulls';
import { useNewWorktree } from './useNewWorktree';
import { usePerform, useRuns } from './useRuns';
import type { Run } from './useRuns';
import { useWorktreeRow } from './useWorktreeRow';
import { RunProgress } from './WorktreeLines';

const NAME = 'worktrees';

const useMakingRow = () => {
  const hex = useHex();
  const perform = usePerform();

  const again = ({ work, dismiss }: Run) => {
    dismiss();
    perform(work);
  };

  return (path: string, run: Run): PageRow => ({
    id: path,
    start: <RowName icon={icons.worktree} color={hex.muted} label={basename(path)} />,
    end: run.doing && <RunProgress doing={run.doing} since={run.since} />,
    rows: outcomeRows(path, run),
    opened: true,
    moves: run.doing
      ? []
      : [
          { key: 'R', label: 'Try again', run: () => again(run) },
          { key: 'x', label: 'Dismiss', run: run.dismiss },
        ],
  });
};

const isUp = ({ services }: RoutedWorktree) => services.some(({ server }) => server);

const GROUPS = {
  making: { id: 'making', label: 'Getting ready', icon: icons.wrench, iconColor: 'blue' },
  running: { id: 'running', label: 'Running', icon: icons.circleFilled, iconColor: 'success' },
  stopped: { id: 'stopped', label: 'Stopped', icon: icons.circle, iconColor: 'secondary' },
  merged: { id: 'merged', label: 'Merged', icon: icons.pullRequest, iconColor: 'purple' },
} as const;

type WorktreeGroupsOptions = { overview: WorktreesOverview; at?: string; openNew: () => void };

const useWorktreeGroups = ({ overview, at, openNew }: WorktreeGroupsOptions): RowGroup[] => {
  const hex = useHex();
  const { worktrees } = overview;
  const runs = useRuns();
  const pulls = useBranchPulls(worktrees);
  const worktreeRow = useWorktreeRow(pulls);
  const makingRow = useMakingRow();
  const addressRow = useAddressRow();
  const known = new Set([ADDRESSES, ...worktrees.map(({ path }) => path)]);

  const making = Object.entries(runs).flatMap(([path, run]) =>
    !known.has(path) && (run?.doing || run?.failure) ? [makingRow(path, run)] : [],
  );

  const group = (look: Omit<RowGroup, 'note' | 'rows'>, rows: PageRow[]): RowGroup[] =>
    rows.length ? [{ ...look, note: String(rows.length), rows }] : [];

  const rowsOf = (shown: readonly RoutedWorktree[]) =>
    shown.map((worktree) =>
      worktreeRow(worktree, { run: runs[worktree.path], opened: worktree.path === at }),
    );

  const isMerged = (worktree: RoutedWorktree) => pulls.pullOf(worktree)?.state === 'merged';
  const stopped = worktrees.filter((worktree) => !isUp(worktree));

  return [
    ...group(GROUPS.making, making),
    ...group(GROUPS.running, rowsOf(worktrees.filter(isUp))),
    ...group(GROUPS.stopped, rowsOf(stopped.filter((worktree) => !isMerged(worktree)))),
    ...group(GROUPS.merged, rowsOf(stopped.filter(isMerged))),
    {
      id: 'more',
      label: 'More',
      icon: icons.more,
      iconColor: 'secondary',
      rows: [
        {
          id: 'new',
          start: (
            <RowName
              icon={icons.plus}
              color={hex.success}
              label="New worktree"
              rest="on a new branch, or one you have"
            />
          ),
          run: openNew,
        },
        addressRow({ overview, run: runs[ADDRESSES], opened: at === ADDRESSES }),
      ],
    },
  ];
};

const EMPTY: WorktreesOverview = {
  proxy: 'missing',
  catalog: [],
  worktrees: [],
  others: [],
  stale: [],
};

type WorktreesPageProps = ViewParams['worktrees'] & { onBack: () => void };

export const WorktreesPage = ({ at, create, onBack }: WorktreesPageProps) => {
  const { pick } = usePageStore().getState();
  const queries = useQueryClient();
  const { data, error } = useQuery(useWorktreeQueries().all());
  const overview = data ?? EMPTY;
  const ready = data !== undefined;

  const newWorktree = useNewWorktree({
    overview,
    fromCommand: create,
    onMade: (path) => pick(NAME, path),
  });

  const openNew = () => showPopup(newWorktree);
  const groups = useWorktreeGroups({ overview, at, openNew });

  usePopupOnArrival(ready && create && newWorktree);

  const refresh = () => {
    void queries.invalidateQueries({ queryKey: WORKTREES_KEY });
    void queries.invalidateQueries({ queryKey: githubKey() });
  };

  const reading: RowGroup = {
    ...headingOf(sharedSections.worktrees),
    id: 'reading',
    says: error ? { text: error.message, failed: true } : { text: 'Looking at each worktree...' },
    rows: [],
  };

  return (
    <RowsPage
      name={NAME}
      start={at}
      groups={[...(error || !ready ? [reading] : []), ...(ready ? groups : [])]}
      acts={[
        ...(ready ? [{ key: 'n', label: 'New worktree', run: openNew }] : []),
        { key: 'r', label: 'Refresh', run: refresh },
      ]}
      onBack={onBack}
    />
  );
};
