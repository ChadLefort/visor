import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { GithubPull } from '@visor/shared/github';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, useState } from 'react';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';
import { useSidebarSearchState } from '@/web/router/sidebar-search-state';
import { SidebarFilters, SidebarSearch } from '@/web/shared/SidebarSearch';
import { readHeadedSections, useListsShape, useRememberLists } from '@/web/shell/sidebar-shape';
import { SidebarListSkeleton, SkeletonRows } from '@/web/shell/SidebarListSkeleton';

import { needsAttention } from './filters';
import { PullStateIcon } from './parts';
import { pullOptions, pullsOptions } from './queries';
import { githubSidebar } from './sidebar';
import { StackGroup } from './StackGroup';
import { stackEntries } from './stacks';
import { usePendingStatus } from './usePullStatus';

const useGithubSidebar = (handoffs: NeedsYouItem[]) => {
  const params: { owner?: string; repo?: string; number?: string } = useParams({ strict: false });
  const repository = params.owner && params.repo ? `${params.owner}/${params.repo}` : '';
  const pulls = useQuery(pullsOptions);
  const covered = new Set(handoffs.flatMap((item) => item.pulls));

  // The open page owns detail reads; this observer only keeps its cached PR in navigation.
  const current = useQuery({
    ...pullOptions(repository, Number(params.number) || 0),
    enabled: false,
  });

  const { query, setQuery, filter, setFilter } = useSidebarSearchState('github');
  // A pull request just marked ready, turned back into a draft, closed or reopened shows so here too.
  const pending = usePendingStatus();

  const lists = githubSidebar(
    pulls.data && {
      ...pulls.data,
      authored: pulls.data.authored.map(pending),
      reviewing: pulls.data.reviewing.map(pending),
    },
    current.data && pending(current.data.pull),
    query,
    filter,
    covered,
    params.number ? `${repository}#${params.number}` : undefined,
  );

  return { pulls, lists, query, setQuery, setFilter, repository, number: params.number };
};

type PullLinkProps = { pull: GithubPull; selected: boolean; onNavigate?: () => void };

const PullLink: FC<PullLinkProps> = ({ pull, selected, onNavigate }) => {
  const [owner = '', repo = ''] = pull.repository.split('/');

  return (
    <Link
      to="/github/$owner/$repo/pull/$number"
      params={{ owner, repo, number: String(pull.number) }}
      search={(previous) => ({ ...previous, tab: undefined })}
      className={`ticket-item${selected ? ' selected' : ''}`}
      aria-current={selected ? 'page' : undefined}
      onClick={onNavigate}
      {...{ [VIM.item]: true }}
    >
      <ConversationRowContent
        inlineHeader
        header={
          <>
            <span className="mono">#{pull.number}</span>
            <PullStateIcon pull={pull} />
          </>
        }
        summary={pull.title}
      />
    </Link>
  );
};

type RepositoryPullsProps = {
  group: ReturnType<typeof githubSidebar>['groups'][number];
  repository: string;
  number?: string;
  onNavigate?: () => void;
};

const RepositoryPulls: FC<RepositoryPullsProps> = ({ group, repository, number, onNavigate }) => (
  <section aria-label={group.repository}>
    <div className="ticket-heading">
      <Link
        className="nav-heading"
        to="/github"
        search={(previous) => ({
          ...previous,
          tab: undefined,
          repo: group.repository,
          show: undefined,
          q: undefined,
        })}
        onClick={onNavigate}
      >
        {group.repository}
        <span className="subtle-count">{group.pulls.length}</span>
      </Link>
    </div>
    {stackEntries(group.pulls).map((entry) => {
      const selected = (pull: GithubPull) =>
        repository === pull.repository && number === String(pull.number);

      const row = (pull: GithubPull) => (
        <PullLink key={pull.number} pull={pull} selected={selected(pull)} onNavigate={onNavigate} />
      );

      // A stack's parts sit together on its timeline, which its heading folds away.
      return entry.kind === 'pull' ? (
        row(entry.pull)
      ) : (
        <StackGroup
          key={entry.id}
          stack={entry}
          rows={entry.pulls.map(row)}
          defaultExpanded={entry.pulls.some((pull) => selected(pull) || needsAttention(pull))}
          className="sidebar-stack"
        />
      );
    })}
  </section>
);

/**
 * The repositories as this list last showed them, each heading over the room and rows its pull
 * requests took; never seen here, a few rows.
 */
const GithubListSkeleton: FC = () => {
  const sections = useListsShape('github');

  if (!sections) return <SidebarListSkeleton label="Reading GitHub" search={false} />;

  return (
    // Laid out as the real sections are, straight in the list, so their margins fold the same.
    <div {...skeleton('Reading GitHub')}>
      {sections.map(({ rows, height }, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- The remembered order is fixed.
        <section key={index} style={wave(index)}>
          <div className="ticket-heading">
            <span className="nav-heading">
              <Bone width={index % 2 ? 120 : 150} />
            </span>
          </div>
          <div className="sidebar-skeleton-room" style={{ height }}>
            {rows > 0 && <SkeletonRows rows={rows} />}
          </div>
        </section>
      ))}
    </div>
  );
};

type GithubSidebarListProps = {
  /** Needs you's rows, whose PRs this list leaves to them until a search or filter. */
  handoffs: NeedsYouItem[];
  onNavigate?: () => void;
};

export const GithubSidebarList: FC<GithubSidebarListProps> = ({ handoffs, onNavigate }) => {
  const { pulls, lists, query, setQuery, setFilter, repository, number } =
    useGithubSidebar(handoffs);

  const [list, setList] = useState<HTMLElement | null>(null);

  // The repositories as they land, unfiltered, for the skeleton the next load shows.
  useRememberLists(
    pulls.isSuccess && !query && !lists.chosen.length ? list : null,
    'github',
    readHeadedSections,
  );

  return (
    <>
      <SidebarSearch
        label="Search GitHub pull requests"
        placeholder="Search pull requests…"
        value={query}
        onChange={setQuery}
      >
        <SidebarFilters
          label="Filter GitHub pull requests"
          options={lists.options}
          total={lists.total}
          value={lists.chosen}
          onChange={setFilter}
        />
      </SidebarSearch>
      <div className="sidebar-content">
        <nav
          ref={setList}
          className="ticket-list"
          aria-label="GitHub pull requests"
          {...{ [VIM.list]: true }}
        >
          {lists.groups.map((group) => (
            <RepositoryPulls
              key={group.repository}
              group={group}
              repository={repository}
              number={number}
              onNavigate={onNavigate}
            />
          ))}
          {pulls.isPending && <GithubListSkeleton />}
          {pulls.isError && <p className="sidebar-empty">GitHub is unavailable.</p>}
          {pulls.isSuccess && lists.groups.length === 0 && (
            <p className="sidebar-empty">
              {query || lists.chosen.length
                ? 'No matching pull requests.'
                : lists.total
                  ? 'No other open pull requests.'
                  : 'No open pull requests or review requests.'}
            </p>
          )}
        </nav>
      </div>
    </>
  );
};
