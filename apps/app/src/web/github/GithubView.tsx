import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  type GithubPull,
  type GithubPulls,
  type GithubRun,
  uniquePulls,
} from '@visor/shared/github';
import { errorText } from '@visor/ui/api';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { IconButton } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { listOf, listValue } from '@visor/ui/search-params';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { BookMarked, Link2, RefreshCw } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { useCliOffers } from '@/web/data/installed-tools';
import { DeployView } from '@/web/deploy/DeployView';
import { linkedPullUrls } from '@/web/panels/LinkedItems';
import { PageRowsSkeleton } from '@/web/panels/PageSkeletons';
import { PageTabs } from '@/web/panels/PageTabs';
import { FilterChips, FilteredEmpty, FilterSelect } from '@/web/shared/filters/FilterChips';
import { ClearFilters, FilterMenu, type MenuOption } from '@/web/shared/filters/FilterMenu';
import {
  applyFilter,
  countFilters,
  type FilterDef,
  type FilterOption,
  includesText,
  valueOptions,
} from '@/web/shared/filters/filters';
import { PageSearch } from '@/web/shared/filters/PageSearch';
import { useTypedFilter } from '@/web/shared/filters/useTypedFilter';

import { CiStatusIcon } from './CiStatusIcon';
import {
  AUTHORED_FILTERS,
  type GithubSearch,
  HISTORY_FILTERS,
  isPullHistory,
  needsAttention,
  REVIEW_FILTERS,
  RUN_FILTERS,
} from './filters';
import { LabelPill, PullStateIcon, ReviewBadge, StackPlace } from './parts';
import { pullHistoryOptions, pullsOptions, runsOptions } from './queries';
import { StackGroup } from './StackGroup';
import { stackEntries } from './stacks';
import '@/web/panels/assets/panels.css';
import './assets/github.css';

// Repositories in order of their most recent activity, each with its items.
const byRepository = <T extends { repository: string }>(items: T[]) => {
  const groups = new Map<string, T[]>();

  for (const item of items)
    groups.set(item.repository, [...(groups.get(item.repository) ?? []), item]);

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

const PullRowLink: FC<{ pull: GithubPull; linked: boolean }> = ({ pull, linked }) => {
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
        {linked && (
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

const PullRow: FC<{ pull: GithubPull; linked: boolean }> = (props) => (
  <li>
    <PullRowLink {...props} />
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

const TABS = [
  { id: 'mine', label: 'Your PRs' },
  { id: 'review', label: 'Review requests' },
  { id: 'all', label: 'All PRs' },
  { id: 'actions', label: 'Actions' },
  { id: 'deploy', label: 'Deploy' },
] as const;

type GithubTab = (typeof TABS)[number]['id'];

type GithubHeaderProps = {
  login?: string;
  tab: GithubTab;
  filter: string;
  onFilter: (filter: string) => void;
  fetching: boolean;
  onRefresh: () => void;
};

const GithubHeader: FC<GithubHeaderProps> = ({
  login,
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
  counts: Record<GithubTab, number | undefined>;
  /** Deploy shows only where the app's visor offers deploys. */
  deploys: boolean;
};

const GithubTabs: FC<GithubTabsProps> = ({ tab, counts, deploys }) => (
  <PageTabs label="GitHub lists" current={tab}>
    {TABS.filter((item) => item.id !== 'deploy' || deploys).map((item) => (
      <Link
        key={item.id}
        className="segment"
        to="/github"
        search={(previous) => ({
          ...previous,
          tab: item.id === 'mine' ? undefined : item.id,
          show:
            item.id === 'mine' || item.id === 'all'
              ? listValue(listOf(previous.show).filter(isPullHistory))
              : undefined,
          workflow: undefined,
          label: undefined,
        })}
        activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
        aria-current={tab === item.id ? 'page' : undefined}
      >
        {item.label}
        {counts[item.id] !== undefined && <span className="subtle-count">{counts[item.id]}</span>}
      </Link>
    ))}
  </PageTabs>
);

type PullGroupsProps = {
  pulls: GithubPull[];
  loaded: boolean;
  filtered: boolean;
  /** The pull requests a conversation points at. */
  linked: ReadonlySet<string>;
};

const PullGroups: FC<PullGroupsProps> = ({ pulls, loaded, filtered, linked }) => (
  <>
    {loaded && pulls.length === 0 && filtered && <FilteredEmpty what="pull requests" />}
    {loaded && pulls.length === 0 && !filtered && (
      <p className="page-empty">Nothing open here right now.</p>
    )}
    {byRepository(pulls).map(([repository, items]) => (
      <RepositoryGroup key={repository} repository={repository} count={items.length}>
        {stackEntries(items).map((entry) => {
          // A stack's parts hang on a timeline in order, which its heading folds away.
          return entry.kind === 'pull' ? (
            <PullRow key={entry.pull.url} pull={entry.pull} linked={linked.has(entry.pull.url)} />
          ) : (
            <li key={entry.id} className="page-stack">
              <StackGroup
                stack={entry}
                rows={entry.pulls.map((pull) => (
                  <PullRowLink key={pull.url} pull={pull} linked={linked.has(pull.url)} />
                ))}
                defaultExpanded={entry.pulls.some(needsAttention)}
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
  /** How many there are before the chips narrow them. */
  total: number;
  repositories: FilterOption[];
  workflows: FilterOption[];
  labels: FilterOption[];
};

type Narrowable = { repository: string; workflow?: string; labels?: { name: string }[] };

const labelNames = (item: Narrowable) => (item.labels ?? []).map((label) => label.name);

// Text first, then repository, workflow and label, then the chip, so each control counts what
// the ones before it leave. Choices in one control widen it, and a pull request counts once for
// each of its labels.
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

// The tabs count open work, whichever state is chosen.
const tabCounts = (open: GithubPulls | undefined): Record<GithubTab, number | undefined> => ({
  all: open ? combined(open).length : undefined,
  mine: open?.authored.length,
  review: open?.reviewing.length,
  actions: undefined,
  deploy: undefined,
});

// The lists on show read as one: in once each one is, with the first error any of them hit.
const together = (queries: readonly UseQueryResult<unknown>[]) => ({
  isPending: queries.some((query) => query.isPending),
  isFetching: queries.some((query) => query.isFetching),
  loaded: queries.every((query) => query.data !== undefined),
  error: queries.find((query) => query.error)?.error ?? null,
  refetch: () => Promise.all(queries.map((query) => query.refetch())),
});

const usePullLists = (tab: GithubTab, show: readonly string[]) => {
  const open = useQuery(pullsOptions);
  const ownerView = tab === 'mine' || tab === 'all';
  // History is read from GitHub only once its state is chosen, beside the open work.
  const history = ownerView ? show.filter(isPullHistory) : [];
  const merged = useQuery({ ...pullHistoryOptions('merged'), enabled: history.includes('merged') });
  const closed = useQuery({ ...pullHistoryOptions('closed'), enabled: history.includes('closed') });
  const read = [open, ...history.map((state) => ({ merged, closed })[state])];
  const authored = uniquePulls(read.flatMap((query) => query.data?.authored ?? []));
  const all = uniquePulls(read.flatMap((query) => combined(query.data)));
  const source = tab === 'all' ? all : tab === 'review' ? open.data?.reviewing : authored;

  return {
    login: open.data?.login,
    pulls: together(read),
    source,
    ownerView,
    history,
    fetched: { merged: Boolean(merged.data), closed: Boolean(closed.data) },
    counts: tabCounts(open.data),
    states: uniquePulls([
      ...(open.data?.authored ?? []),
      ...(tab === 'all' ? (open.data?.reviewing ?? []) : []),
      ...(merged.data?.authored ?? []),
      ...(closed.data?.authored ?? []),
    ]),
  };
};

const useGithubLists = (tab: GithubTab, filter: string, search: GithubSearch) => {
  const { login, pulls, source, ownerView, history, fetched, counts, states } = usePullLists(
    tab,
    listOf(search.show),
  );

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

  // History not read yet has no count to show.
  const stateOptions = stateCounts.chips.map(({ count, ...chip }) =>
    isPullHistory(chip.id) && !fetched[chip.id] ? chip : { ...chip, count },
  );

  return {
    login,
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
  /** The owner's open and history states, in place of the chips. */
  stateOptions?: MenuOption[];
  onChange: (changes: Partial<GithubSearch>) => void;
};

// A state only another tab has, still in the address, isn't one of this tab's choices.
const known = (show: GithubSearch['show'], options: readonly MenuOption[]) =>
  listOf(show).filter((id) => options.some((option) => option.id === id));

const GithubFilters: FC<GithubFiltersProps> = ({
  tab,
  search,
  narrowed,
  stateOptions,
  onChange,
}) => (
  <div className="page-filters" role="group" aria-label="GitHub filters">
    {stateOptions ? (
      <FilterMenu
        label="Pull request state"
        options={stateOptions}
        value={known(search.show, stateOptions)}
        onChange={(show) => onChange({ show: listValue(show) })}
        clearable={false}
      />
    ) : (
      <FilterChips
        label={tab === 'actions' ? 'Run state' : 'Pull request state'}
        options={narrowed.chips}
        total={narrowed.total}
        value={known(search.show, narrowed.chips)}
        onChange={(show) => onChange({ show: listValue(show) })}
        clearable={false}
      />
    )}
    <FilterSelect
      label="Repository"
      all="All repositories"
      clearable={false}
      options={narrowed.repositories}
      value={listOf(search.repo)}
      onChange={(repo) => onChange({ repo: listValue(repo), workflow: undefined })}
    />
    {tab !== 'actions' && (
      <FilterSelect
        label="Label"
        all="All labels"
        clearable={false}
        options={narrowed.labels}
        value={listOf(search.label)}
        onChange={(label) => onChange({ label: listValue(label) })}
      />
    )}
    {tab === 'actions' && (
      <FilterSelect
        label="Workflow"
        all="All workflows"
        clearable={false}
        options={narrowed.workflows}
        value={listOf(search.workflow)}
        onChange={(workflow) => onChange({ workflow: listValue(workflow) })}
      />
    )}
    <ClearFilters
      active={Boolean(search.show || search.repo || search.workflow || search.label)}
      onClear={() =>
        onChange({ show: undefined, repo: undefined, workflow: undefined, label: undefined })
      }
    />
  </div>
);

type GithubListsProps = {
  tab: GithubTab;
  lists: ReturnType<typeof useGithubLists>;
  filtered: boolean;
  linked: PullGroupsProps['linked'];
};

// The open tab's list, or Deploy, which reads visor instead of GitHub.
const GithubLists: FC<GithubListsProps> = ({ tab, lists, filtered, linked }) => {
  const { query, history } = lists;

  if (tab === 'deploy') return <DeployView />;

  return (
    <>
      {query.isPending && <PageRowsSkeleton label="Reading GitHub" />}
      {query.error && (
        <ErrorNotice
          retry={() => {
            void query.refetch();
          }}
        >
          {errorText(query.error)}
        </ErrorNotice>
      )}
      {history.length > 0 && query.loaded && (
        <p className="panel-muted">
          The 50 most recently updated {history.join(' and ')} pull requests.
        </p>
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
          linked={linked}
        />
      )}
    </>
  );
};

// Pull requests, owner history and Actions runs across every repository gh can see.
export const GithubView: FC = () => {
  const search = useSearch({ from: '/_workspace/github/' });
  const navigate = useNavigate({ from: '/github/' });
  const { tab = 'mine' } = search;
  const linked = new Set(useDashboardPart(linkedPullUrls).data);

  const change = (changes: Partial<GithubSearch>) => {
    void navigate({ search: (previous) => ({ ...previous, ...changes }), replace: true });
  };

  const typed = useTypedFilter(search.q ?? '', (next) => change({ q: next || undefined }));
  const filter = typed.text;
  const deploys = useCliOffers('deploy');
  // A link to Deploy where visor doesn't deploy opens the pull requests instead.
  const shown = tab === 'deploy' && !deploys ? 'mine' : tab;
  const lists = useGithubLists(shown, filter, search);
  const { query, counts } = lists;
  const filtered = Boolean(filter || search.show || search.repo || search.workflow || search.label);

  return (
    <section className="page" aria-labelledby="github-title" {...{ [VIM.list]: true }}>
      <GithubHeader
        login={lists.login}
        tab={shown}
        filter={filter}
        onFilter={typed.change}
        fetching={query.isFetching}
        onRefresh={() => {
          void query.refetch();
        }}
      />
      <div className="page-toolbar">
        <GithubTabs tab={shown} counts={counts} deploys={deploys} />
        {shown !== 'deploy' && (
          <GithubFilters
            tab={shown}
            search={search}
            narrowed={lists.narrowed}
            stateOptions={lists.stateOptions}
            onChange={change}
          />
        )}
      </div>
      <GithubLists tab={shown} lists={lists} filtered={filtered} linked={linked} />
    </section>
  );
};
