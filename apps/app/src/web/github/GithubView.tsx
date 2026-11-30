import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { uniquePulls } from '@visor/shared/github';
import type { GithubPull, GithubPulls, GithubRun } from '@visor/shared/github';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { IconButton } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { listOf, listValue } from '@visor/ui/search-params';
import { Bone, TextBone } from '@visor/ui/Skeleton';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { BookMarked, Link2, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import type { FC, ReactNode } from 'react';

import { useInstalledTools } from '~/web/data/installed-tools';
import { DeploySkeleton } from '~/web/deploy/DeploySkeleton';
import { DeployView } from '~/web/deploy/DeployView';
import { CountBone } from '~/web/panels/PageSkeletons';
import { PageTabs } from '~/web/panels/PageTabs';
import { FilterChips, FilteredEmpty, FilterSelect } from '~/web/shared/filters/FilterChips';
import { ClearFilters, FilterMenu } from '~/web/shared/filters/FilterMenu';
import type { MenuOption } from '~/web/shared/filters/FilterMenu';
import {
  applyFilter,
  countFilters,
  includesText,
  valueOptions,
} from '~/web/shared/filters/filters';
import type { FilterDef, FilterOption } from '~/web/shared/filters/filters';
import { PageSearch } from '~/web/shared/filters/PageSearch';
import { useTypedFilter } from '~/web/shared/filters/useTypedFilter';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { CiStatusIcon } from './CiStatusIcon';
import {
  AUTHORED_FILTERS,
  HISTORY_FILTERS,
  isPullHistory,
  REVIEW_FILTERS,
  RUN_FILTERS,
} from './filters';
import type { GithubSearch } from './filters';
import { FIRST_SHAPES, isListTab, rememberShapes, useListShapes } from './list-shapes';
import type { EntryShape, FilterSlot, ListShape, RowShape } from './list-shapes';
import { FilterBone, ListSkeleton } from './ListSkeleton';
import { LabelPill, PullStateIcon, ReviewBadge, StackPlace } from './parts';
import { everyPullOptions, pullHistoryOptions, pullsOptions, runsOptions } from './queries';
import { StackGroup } from './StackGroup';
import { stackEntries } from './stacks';
import { COUNTED_TABS, GITHUB_TABS } from './tabs';
import type { GithubTab } from './tabs';
import '~/web/panels/assets/panels.css';
import './assets/github.css';

const byRepository = <T extends { repository: string }>(items: T[]) => {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    groups.set(item.repository, [...(groups.get(item.repository) ?? []), item]);
  }

  return [...groups];
};

const RepositoryGroup: FC<{ repository: string; count: number; children: ReactNode }> = ({
  repository,
  count,
  children,
}) => (
  <section className="page-card" aria-label={repository}>
    <header className="page-card-heading">
      <BookMarked size={16} aria-hidden="true" />
      <span className="mono">{repository}</span>
      <span className="subtle-count">{count}</span>
    </header>
    <ul className="page-rows">{children}</ul>
  </section>
);

const PullRowLink: FC<{ pull: GithubPull }> = ({ pull }) => {
  const [owner = '', repo = ''] = pull.repository.split('/');

  return (
    <Link
      className="page-row"
      {...{ [VIM.item]: true }}
      to="/github/$owner/$repo/pull/$number"
      params={{ owner, repo, number: String(pull.number) }}
      search={({ show: _show, repo: _repo, workflow: _workflow, label: _label, ...previous }) => ({
        ...previous,
        tab: undefined,
      })}
    >
      <PullStateIcon pull={pull} />
      <span className="page-row-main">
        <span className="page-row-title">{pull.title}</span>
        <span className="page-row-meta">
          <span>#{pull.number}</span>
          <span>{pull.author}</span>
          <span className="mono">{pull.branch}</span>
          {pull.stack && <StackPlace stack={pull.stack} />}
          <span>updated {relativeTime(pull.updatedAt)}</span>
        </span>
        {pull.labels.length > 0 && (
          <span className="label-list">
            {pull.labels.map((label) => (
              <LabelPill key={label.name} label={label} />
            ))}
          </span>
        )}
      </span>
      <span className="page-row-side">
        {pull.linked && (
          <span className="page-row-linked" title="Linked to a chat">
            <Link2 size={15} aria-label="Linked to a chat" />
          </span>
        )}
        {pull.mergeable === 'conflicting' && <span className="badge badge-danger">Conflicts</span>}
        <ReviewBadge review={pull.review} />
        <CiStatusIcon state={pull.checks} />
      </span>
    </Link>
  );
};

const PullRow: FC<{ pull: GithubPull }> = ({ pull }) => (
  <li>
    <PullRowLink pull={pull} />
  </li>
);

const RunRow: FC<{ run: GithubRun }> = ({ run }) => {
  const [owner = '', repo = ''] = run.repository.split('/');

  return (
    <li>
      <Link
        className="page-row"
        {...{ [VIM.item]: true }}
        to="/github/$owner/$repo/actions/runs/$id"
        params={{ owner, repo, id: String(run.id) }}
        search={({
          show: _show,
          repo: _repo,
          workflow: _workflow,
          label: _label,
          ...previous
        }) => ({
          ...previous,
          tab: undefined,
        })}
      >
        <CiStatusIcon state={run.state} size={18} />
        <span className="page-row-main">
          <span className="page-row-title">{run.title || run.workflow}</span>
          <span className="page-row-meta">
            <span>{run.workflow}</span>
            <span className="mono">{run.branch}</span>
            <span>{run.event.replaceAll('_', ' ')}</span>
            <span>{relativeTime(run.createdAt)}</span>
          </span>
        </span>
      </Link>
    </li>
  );
};

const TAB_LABELS: Record<GithubTab, string> = {
  mine: 'Your PRs',
  review: 'Review requests',
  all: 'All PRs',
  actions: 'Actions',
  deploy: 'Deploy',
};

type GithubHeaderProps = {
  login?: string;
  readingLogin?: string | null;
  tab: GithubTab;
  filter: string;
  onFilter: (filter: string) => void;
  fetching: boolean;
  onRefresh: () => void;
};

const LoginBone: FC<{ login: string | null }> = ({ login }) => (
  <span className="page-title-detail">
    {login ? <TextBone text={`@${login}`} /> : <Bone width={70} />}
  </span>
);

const GithubHeader: FC<GithubHeaderProps> = ({
  login,
  readingLogin,
  tab,
  filter,
  onFilter,
  fetching,
  onRefresh,
}) => (
  <header className="page-header" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <div className="page-title">
      <GithubIcon size={24} />
      <h1 id="github-title">GitHub</h1>
      {login && <span className="page-title-detail">@{login}</span>}
      {!login && readingLogin !== undefined && <LoginBone login={readingLogin} />}
    </div>
    {/* Deploy reads visor, with nothing to filter or refresh here. */}
    {tab !== 'deploy' && (
      <div className="page-actions">
        <PageSearch
          label="Filter"
          value={filter}
          onChange={onFilter}
          placeholder={tab === 'actions' ? 'Filter runs' : 'Filter pull requests'}
        />
        <IconButton label="Refresh" isDisabled={fetching} onPress={() => onRefresh()}>
          <RefreshCw size={17} className={fetching ? 'spin' : undefined} />
        </IconButton>
      </div>
    )}
  </header>
);

type GithubTabsProps = {
  tab: GithubTab;
  counts: Partial<Record<GithubTab, number>>;
  readingCounts?: Partial<Record<GithubTab, number>>;
  deploys: boolean | undefined;
  deployed: boolean;
};

const COUNTED: readonly GithubTab[] = COUNTED_TABS;

const TabCount: FC<Pick<GithubTabsProps, 'counts' | 'readingCounts'> & { id: GithubTab }> = ({
  id,
  counts,
  readingCounts,
}) => {
  if (counts[id] !== undefined) return <span className="subtle-count">{counts[id]}</span>;

  return readingCounts && COUNTED.includes(id) ? <CountBone count={readingCounts[id]} /> : null;
};

const GithubTabs: FC<GithubTabsProps> = ({ tab, counts, readingCounts, deploys, deployed }) => (
  <PageTabs label="GitHub lists" current={tab}>
    {GITHUB_TABS.filter(
      (id) => id !== 'deploy' || deploys || (deploys === undefined && tab === 'deploy'),
    ).map((id) => (
      <Link
        key={id}
        className="segment"
        to="/github"
        search={(previous) => ({
          ...previous,
          tab: id === 'mine' ? undefined : id,
          show:
            id === 'mine' || id === 'all'
              ? listValue(listOf(previous.show).filter(isPullHistory))
              : undefined,
          workflow: undefined,
          label: undefined,
        })}
        activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
        aria-current={tab === id ? 'page' : undefined}
      >
        {TAB_LABELS[id]}
        <TabCount id={id} counts={counts} readingCounts={readingCounts} />
      </Link>
    ))}
    {deploys === undefined && tab !== 'deploy' && deployed && (
      <span className="segment" aria-hidden="true">
        <TextBone text="Deploy" />
      </span>
    )}
  </PageTabs>
);

type PullGroupsProps = {
  pulls: GithubPull[];
  loaded: boolean;
  filtered: boolean;
};

const PullGroups: FC<PullGroupsProps> = ({ pulls, loaded, filtered }) => (
  <>
    {loaded && pulls.length === 0 && filtered && <FilteredEmpty what="pull requests" />}
    {loaded && pulls.length === 0 && !filtered && (
      <p className="page-empty">Nothing open here right now.</p>
    )}
    {byRepository(pulls).map(([repository, items]) => (
      <RepositoryGroup key={repository} repository={repository} count={items.length}>
        {stackEntries(items).map((entry) => {
          return entry.kind === 'pull' ? (
            <PullRow key={entry.pull.url} pull={entry.pull} />
          ) : (
            <li key={entry.id} className="page-stack">
              <StackGroup
                stack={entry}
                rows={entry.pulls.map((pull) => (
                  <PullRowLink key={pull.url} pull={pull} />
                ))}
                defaultExpanded={entry.attention}
              />
            </li>
          );
        })}
      </RepositoryGroup>
    ))}
  </>
);

type RunGroupsProps = {
  runs: GithubRun[];
  loaded: boolean;
  filtered: boolean;
};

const RunGroups: FC<RunGroupsProps> = ({ runs, loaded, filtered }) => (
  <>
    {loaded && runs.length === 0 && filtered && <FilteredEmpty what="runs" />}
    {loaded && runs.length === 0 && !filtered && (
      <p className="page-empty">
        No runs you triggered in the repositories of your open pull requests.
      </p>
    )}
    {byRepository(runs).map(([repository, items]) => (
      <RepositoryGroup key={repository} repository={repository} count={items.length}>
        {items.map((run) => (
          <RunRow key={run.id} run={run} />
        ))}
      </RepositoryGroup>
    ))}
  </>
);

type Narrowed<T> = {
  shown: T[];
  chips: FilterOption[];
  total: number;
  repositories: FilterOption[];
  workflows: FilterOption[];
  labels: FilterOption[];
};

type Narrowable = { repository: string; workflow?: string; labels?: { name: string }[] };

const labelNames = (item: Narrowable) => (item.labels ?? []).map((label) => label.name);

// Text first, then repository, workflow and label, then the chip, so each control counts what the ones before it leave.
const narrow = <T extends Narrowable>(
  items: T[],
  search: GithubSearch,
  defs: readonly FilterDef<T>[],
  text: (item: T) => string[],
  filter: string,
): Narrowed<T> => {
  const repos = new Set(listOf(search.repo));
  const workflows = new Set(listOf(search.workflow));
  const labels = new Set(listOf(search.label));
  const typed = items.filter((item) => includesText(filter, ...text(item)));
  const inRepository = typed.filter((item) => !repos.size || repos.has(item.repository));

  const inWorkflow = inRepository.filter(
    (item) => !workflows.size || (item.workflow !== undefined && workflows.has(item.workflow)),
  );

  const inLabel = inWorkflow.filter(
    (item) => !labels.size || labelNames(item).some((name) => labels.has(name)),
  );

  return {
    shown: applyFilter(defs, inLabel, listOf(search.show)),
    chips: countFilters(defs, inLabel),
    total: inLabel.length,
    repositories: valueOptions(typed, (item) => item.repository),
    workflows: valueOptions(
      inRepository.filter((item) => item.workflow !== undefined),
      (item) => item.workflow ?? '',
    ),
    labels: valueOptions(
      inWorkflow.flatMap((item) => labelNames(item).map((name) => ({ name }))),
      (label) => label.name,
    ),
  };
};

const combined = (data: GithubPulls | undefined) =>
  uniquePulls([...(data?.authored ?? []), ...(data?.reviewing ?? [])]);

const tabCounts = (
  open: GithubPulls | undefined,
  every: GithubPull[] | undefined,
): Partial<Record<GithubTab, number>> => ({
  all: open && every ? uniquePulls([...every, ...combined(open)]).length : undefined,
  mine: open?.authored.length,
  review: open?.reviewing.length,
});

const together = (queries: readonly UseQueryResult[]) => ({
  isPending: queries.some((query) => query.isPending),
  isFetching: queries.some((query) => query.isFetching),
  loaded: queries.every((query) => query.data !== undefined),
  error: queries.find((query) => query.error)?.error ?? null,
  refetch: () => Promise.all(queries.map((query) => query.refetch())),
});

const usePullLists = (tab: GithubTab, show: readonly string[]) => {
  const open = useQuery(pullsOptions);
  const ownerView = tab === 'mine' || tab === 'all';
  const history = ownerView ? show.filter(isPullHistory) : [];
  const merged = useQuery({ ...pullHistoryOptions('merged'), enabled: history.includes('merged') });
  const closed = useQuery({ ...pullHistoryOptions('closed'), enabled: history.includes('closed') });
  const everyOpen = useQuery(everyPullOptions('open'));
  const everyHistory = tab === 'all' ? history : [];

  const everyMerged = useQuery({
    ...everyPullOptions('merged'),
    enabled: everyHistory.includes('merged'),
  });

  const everyClosed = useQuery({
    ...everyPullOptions('closed'),
    enabled: everyHistory.includes('closed'),
  });

  const read = [open, ...history.map((state) => ({ merged, closed })[state])];

  const everyRead = [
    everyOpen,
    ...everyHistory.map((state) => ({ merged: everyMerged, closed: everyClosed })[state]),
  ];

  const every = everyRead.flatMap((query) => query.data ?? []);
  const authored = uniquePulls(read.flatMap((query) => query.data?.authored ?? []));
  const all = uniquePulls([...every, ...read.flatMap((query) => combined(query.data))]);
  const source = tab === 'all' ? all : tab === 'review' ? open.data?.reviewing : authored;

  return {
    login: open.data?.login,
    reading: open.isPending || (tab === 'all' && everyOpen.isPending),
    pulls: together(tab === 'all' ? [...read, ...everyRead] : read),
    source,
    ownerView,
    history,
    fetched: { merged: Boolean(merged.data), closed: Boolean(closed.data) },
    counts: tabCounts(open.data, everyOpen.data),
    states: uniquePulls([
      ...(open.data?.authored ?? []),
      ...(tab === 'all' ? [...(open.data?.reviewing ?? []), ...every] : []),
      ...(merged.data?.authored ?? []),
      ...(closed.data?.authored ?? []),
    ]),
  };
};

const useGithubLists = (tab: GithubTab, filter: string, search: GithubSearch) => {
  const { login, reading, pulls, source, ownerView, history, fetched, counts, states } =
    usePullLists(tab, listOf(search.show));

  const runQuery = useQuery({ ...runsOptions, enabled: tab === 'actions' });
  const runs = together([runQuery]);

  const stateCounts = narrow(
    states,
    search,
    [...AUTHORED_FILTERS, ...HISTORY_FILTERS],
    (pull) => [pull.title, pull.repository, pull.branch, `#${pull.number}`, ...labelNames(pull)],
    filter,
  );

  const narrowedPulls = narrow(
    source ?? [],
    search,
    tab === 'review' ? REVIEW_FILTERS : [...AUTHORED_FILTERS, ...HISTORY_FILTERS],
    (pull) => [pull.title, pull.repository, pull.branch, `#${pull.number}`, ...labelNames(pull)],
    filter,
  );

  const narrowedRuns = narrow(
    runQuery.data ?? [],
    search,
    RUN_FILTERS,
    (run) => [run.title, run.workflow, run.repository, run.branch],
    filter,
  );

  const stateOptions = stateCounts.chips.map(({ count, ...chip }) =>
    isPullHistory(chip.id) && !fetched[chip.id] ? chip : { ...chip, count },
  );

  return {
    login,
    reading,
    query: tab === 'actions' ? runs : pulls,
    history,
    counts,
    narrowed: tab === 'actions' ? narrowedRuns : narrowedPulls,
    stateOptions: ownerView ? stateOptions : undefined,
    shownPulls: narrowedPulls.shown,
    shownRuns: narrowedRuns.shown,
  };
};

type GithubFiltersProps = {
  tab: GithubTab;
  search: GithubSearch;
  narrowed: Narrowed<unknown>;
  stateOptions?: MenuOption[];
  reading?: readonly FilterSlot[];
  onChange: (changes: Partial<GithubSearch>) => void;
};

// A state only another tab has, still in the address, isn't one of this tab's choices.
const known = (show: GithubSearch['show'], options: readonly MenuOption[]) =>
  listOf(show).filter((id) => options.some((option) => option.id === id));

const shownFilters = ({
  tab,
  search,
  narrowed,
  stateOptions,
}: Omit<GithubFiltersProps, 'onChange' | 'reading'>): FilterSlot[] => {
  const chips = narrowed.chips.filter(
    (option) => option.count > 0 && option.count < narrowed.total,
  );

  const choosable = (options: FilterOption[], value: GithubSearch['repo']) =>
    options.length > 1 || listOf(value).length > 0;

  const shown: Record<FilterSlot, boolean> = {
    state:
      Boolean(stateOptions) || chips.length > 0 || known(search.show, narrowed.chips).length > 0,
    repo: choosable(narrowed.repositories, search.repo),
    label: tab !== 'actions' && choosable(narrowed.labels, search.label),
    workflow: tab === 'actions' && choosable(narrowed.workflows, search.workflow),
  };

  return (['state', 'repo', 'label', 'workflow'] as const).filter((slot) => shown[slot]);
};

const GithubFilters: FC<GithubFiltersProps> = ({ reading, ...props }) => {
  const shown = new Set(shownFilters(props));
  const bone = (slot: FilterSlot) => !shown.has(slot) && reading?.includes(slot);
  const pull = props.tab !== 'actions';

  return (
    <div className="page-filters" role="group" aria-label="GitHub filters">
      {(['state', 'repo', 'label', 'workflow'] as const).map((slot) =>
        bone(slot) ? (
          <FilterBone key={slot} slot={slot} pull={pull} />
        ) : (
          <FilterControl key={slot} slot={slot} {...props} />
        ),
      )}
      <ClearFilters
        active={Boolean(
          props.search.show || props.search.repo || props.search.workflow || props.search.label,
        )}
        onClear={() =>
          props.onChange({
            show: undefined,
            repo: undefined,
            workflow: undefined,
            label: undefined,
          })
        }
      />
    </div>
  );
};

const FilterControl: FC<Omit<GithubFiltersProps, 'reading'> & { slot: FilterSlot }> = ({
  slot,
  tab,
  search,
  narrowed,
  stateOptions,
  onChange,
}) => {
  const change = (field: 'show' | 'label' | 'workflow') => (value: string[]) =>
    onChange({ [field]: listValue(value) });

  if (slot === 'state') {
    return stateOptions ? (
      <FilterMenu
        label="Pull request state"
        options={stateOptions}
        value={known(search.show, stateOptions)}
        onChange={change('show')}
        clearable={false}
      />
    ) : (
      <FilterChips
        label={tab === 'actions' ? 'Run state' : 'Pull request state'}
        options={narrowed.chips}
        total={narrowed.total}
        value={known(search.show, narrowed.chips)}
        onChange={change('show')}
        clearable={false}
      />
    );
  }

  if (slot === 'repo') {
    return (
      <FilterSelect
        label="Repository"
        all="All repositories"
        clearable={false}
        options={narrowed.repositories}
        value={listOf(search.repo)}
        onChange={(repo) => onChange({ repo: listValue(repo), workflow: undefined })}
      />
    );
  }

  if (slot === 'label') {
    return tab === 'actions' ? null : (
      <FilterSelect
        label="Label"
        all="All labels"
        clearable={false}
        options={narrowed.labels}
        value={listOf(search.label)}
        onChange={change('label')}
      />
    );
  }

  return tab === 'actions' ? (
    <FilterSelect
      label="Workflow"
      all="All workflows"
      clearable={false}
      options={narrowed.workflows}
      value={listOf(search.workflow)}
      onChange={change('workflow')}
    />
  ) : null;
};

const rowShape = (pull: GithubPull): RowShape => ({
  labels: pull.labels.length > 0,
  badge: pull.review !== 'none' || pull.mergeable === 'conflicting',
  meta: [`#${pull.number}`, pull.author, pull.branch, `updated ${relativeTime(pull.updatedAt)}`],
});

const pullShape = (pulls: GithubPull[]): EntryShape[][] =>
  byRepository(pulls).map(([, items]) =>
    stackEntries(items).map((entry) =>
      entry.kind === 'pull'
        ? rowShape(entry.pull)
        : {
            stack: entry.pulls.map(rowShape),
            open: entry.attention,
            base: entry.pulls.at(-1)?.stack?.position === 1,
          },
    ),
  );

const runShape = (runs: GithubRun[]): EntryShape[][] =>
  byRepository(runs).map(([, items]) =>
    items.map((run) => ({
      labels: false,
      badge: false,
      meta: [run.workflow, run.branch, run.event.replaceAll('_', ' '), relativeTime(run.createdAt)],
    })),
  );

type GithubListsProps = {
  tab: GithubTab;
  lists: ReturnType<typeof useGithubLists>;
  filtered: boolean;
  shape?: ListShape;
  deploys: boolean | undefined;
};

const GithubLists: FC<GithubListsProps> = ({ tab, lists, filtered, shape, deploys }) => {
  const { query, history } = lists;

  if (tab === 'deploy') return deploys ? <DeployView /> : <DeploySkeleton />;

  return (
    <>
      {query.error && <QueryErrorNotice query={query} />}
      {/* Known from the address, so it holds its line while the lists load. */}
      {history.length > 0 && !query.error && (
        <p className="panel-muted">
          The 50 most recently updated {history.join(' and ')} pull requests.
        </p>
      )}
      {query.isPending && shape && (
        <ListSkeleton label="Reading GitHub" shape={shape} pull={tab !== 'actions'} />
      )}
      {/* Rows wait for every chosen list, so history that failed never leaves open work alone. */}
      {tab === 'actions' ? (
        <RunGroups
          runs={query.loaded ? lists.shownRuns : []}
          loaded={query.loaded}
          filtered={filtered}
        />
      ) : (
        <PullGroups
          pulls={query.loaded ? lists.shownPulls : []}
          loaded={query.loaded}
          filtered={filtered}
        />
      )}
    </>
  );
};

type Remembered = {
  tab: GithubTab;
  lists: ReturnType<typeof useGithubLists>;
  filters: FilterSlot[];
  deploys: boolean | undefined;
};

const useRememberShapes = ({ tab, lists, filters, deploys }: Remembered) => {
  const { login, counts, query } = lists;

  const list: ListShape | undefined = query.loaded
    ? {
        groups: tab === 'actions' ? runShape(lists.shownRuns) : pullShape(lists.shownPulls),
        filters,
      }
    : undefined;

  const { mine, review, all } = counts;

  const known =
    mine !== undefined && review !== undefined && all !== undefined
      ? { mine, review, all }
      : undefined;

  // After every render, as the lists change with filters as well as reads; only a change is stored.
  useEffect(() => {
    rememberShapes({ tab, login, counts: known, deploys, list });
  });
};

const useDeploys = () => {
  const tools = useInstalledTools();

  return tools && tools.cli.includes('deploy');
};

export const GithubView: FC = () => {
  const search = useSearch({ from: '/_workspace/github/' });
  const navigate = useNavigate({ from: '/github/' });
  const { tab = 'mine' } = search;
  const remembered = useListShapes();

  const change = (changes: Partial<GithubSearch>) => {
    void navigate({ search: (previous) => ({ ...previous, ...changes }), replace: true });
  };

  const typed = useTypedFilter(search.q ?? '', (next) => change({ q: next || undefined }));
  const filter = typed.text;
  const deploys = useDeploys();
  const shown: GithubTab = tab === 'deploy' && deploys === false ? 'mine' : tab;
  const lists = useGithubLists(shown, filter, search);
  const { query, counts } = lists;
  const filtered = Boolean(filter || search.show || search.repo || search.workflow || search.label);
  const shape = isListTab(shown) ? (remembered.lists[shown] ?? FIRST_SHAPES[shown]) : undefined;

  const narrowing = {
    tab: shown,
    search,
    narrowed: lists.narrowed,
    stateOptions: lists.stateOptions,
  };

  const reading = lists.reading;

  useRememberShapes({ tab: shown, lists, filters: shownFilters(narrowing), deploys });

  return (
    <section className="page" aria-labelledby="github-title" {...{ [VIM.list]: true }}>
      <GithubHeader
        login={lists.login}
        readingLogin={reading ? remembered.login : undefined}
        tab={shown}
        filter={filter}
        onFilter={typed.change}
        fetching={query.isFetching}
        onRefresh={() => {
          void query.refetch();
        }}
      />
      <div className="page-toolbar">
        <GithubTabs
          tab={shown}
          counts={counts}
          readingCounts={reading ? remembered.counts : undefined}
          deploys={deploys}
          deployed={remembered.deploys ?? true}
        />
        {shown !== 'deploy' && (
          <GithubFilters
            {...narrowing}
            reading={query.isPending ? shape?.filters : undefined}
            onChange={change}
          />
        )}
      </div>
      <GithubLists tab={shown} lists={lists} filtered={filtered} shape={shape} deploys={deploys} />
    </section>
  );
};
