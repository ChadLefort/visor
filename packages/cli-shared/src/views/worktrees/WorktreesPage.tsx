import { basename } from 'node:path';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { Spinner } from '@visor/cli-shared/components/Spinner';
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
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useEffectEvent } from 'react';

import { outcomeRows } from './outcome-rows';
import { ADDRESSES, useAddressRow } from './useAddressRow';
import { useNewWorktree } from './useNewWorktree';
import { useRuns } from './useRuns';
import type { Run } from './useRuns';
import { useWorktreeRow } from './useWorktreeRow';

const NAME = 'worktrees';

const useMakingRow = () => {
  const hex = useHex();

  return (path: string, run: Run): PageRow => ({
    id: path,
    start: <RowName icon={icons.worktree} color={hex.muted} label={basename(path)} />,
    end: run.doing && <Spinner label={run.doing} />,
    rows: outcomeRows(path, run),
    opened: true,
    moves: run.doing ? [] : [{ key: 'x', label: 'Dismiss', run: run.dismiss }],
  });
};

const isUp = ({ services }: RoutedWorktree) => services.some(({ server }) => server);

type WorktreeGroupsOptions = { overview: WorktreesOverview; at?: string; openNew: () => void };

const useWorktreeGroups = ({ overview, at, openNew }: WorktreeGroupsOptions): RowGroup[] => {
  const hex = useHex();
  const { worktrees } = overview;
  const runs = useRuns();
  const worktreeRow = useWorktreeRow(worktrees);
  const makingRow = useMakingRow();
  const addressRow = useAddressRow();
  const known = new Set([ADDRESSES, ...worktrees.map(({ path }) => path)]);

  const making = Object.entries(runs).flatMap(([path, run]) =>
    !known.has(path) && (run?.doing || run?.failure) ? [makingRow(path, run)] : [],
  );

  const group = (id: string, label: string, rows: PageRow[]): RowGroup[] =>
    rows.length ? [{ id, label, note: String(rows.length), rows }] : [];

  const rowsOf = (shown: readonly RoutedWorktree[]) =>
    shown.map((worktree) =>
      worktreeRow(worktree, { run: runs[worktree.path], opened: worktree.path === at }),
    );

  return [
    ...group('making', 'Getting ready', making),
    ...group('running', 'Running', rowsOf(worktrees.filter(isUp))),
    ...group('stopped', 'Stopped', rowsOf(worktrees.filter((worktree) => !isUp(worktree)))),
    {
      id: 'more',
      label: 'More',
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

  const openNew = useNewWorktree({
    overview,
    fromCommand: create,
    onMade: (path) => pick(NAME, path),
  });

  const groups = useWorktreeGroups({ overview, at, openNew });

  const openAsked = useEffectEvent(() => {
    if (create) openNew();
  });

  useEffect(() => {
    if (ready) openAsked();
  }, [ready]);

  const refresh = () => {
    void queries.invalidateQueries({ queryKey: WORKTREES_KEY });
    void queries.invalidateQueries({ queryKey: githubKey() });
  };

  const reading: RowGroup = {
    id: 'reading',
    label: 'Worktrees',
    says: error ? { text: error.message, failed: true } : { text: 'Looking at each worktree...' },
    rows: [],
  };

  return (
    <RowsPage
      name={NAME}
      start={at}
      groups={ready ? groups : [reading]}
      acts={[
        ...(ready ? [{ key: 'n', label: 'New worktree', run: openNew }] : []),
        { key: 'r', label: 'Refresh', run: refresh },
      ]}
      onBack={onBack}
    />
  );
};
