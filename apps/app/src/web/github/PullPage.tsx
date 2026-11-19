import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import {
  type GithubCheck,
  type GithubComment,
  type GithubPull,
  type GithubPullDetail,
  type GithubThread,
  pullTicket,
} from '@visor/shared/github';
import { call } from '@visor/ui/api';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { Button, IconButton, RefreshButton } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { displayTime, relativeTime } from '@visor/ui/display-time';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  FileDiff,
  GitBranch,
  GitMerge,
  GitPullRequestClosed,
  ListChecks,
  Maximize2,
  MessageSquare,
  Minimize2,
  PencilLine,
  Reply,
} from 'lucide-react';
import { type FC, type ReactNode, useEffect, useRef, useState } from 'react';

import { useLinkedProjectKeys } from '@/web/jira/useJiraBoard';
import { FeedComposer } from '@/web/panels/FeedComposer';
import { LinkedItems } from '@/web/panels/LinkedItems';
import { CountBone } from '@/web/panels/PageSkeletons';
import { useReplyBox } from '@/web/panels/useReplyBox';
import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';
import { Markdown } from '@/web/shared/markdown/Markdown';
import { Initials } from '@/web/shared/PhotoAvatar';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';
import { type ReviewDraftState, useReviewDraft } from '@/web/shared/review/draft';
import { ExpandedRail } from '@/web/shell/ExpandedNavigation';

import { ChecksSkeleton } from './ChecksSkeleton';
import { CiStatusIcon } from './CiStatusIcon';
import { mergeFact } from './merge-fact';
import { Avatar, DiffStat, PullStateIcon, StackPlace } from './parts';
import { type PullChat, usePullChat } from './pull-chat';
import { pullKey, useRememberPull } from './pull-shape';
import { PullChecks } from './PullChecks';
import { PullDescription } from './PullDescription';
import { GuidedReviewButton, PullFiles, ResolveThreadButton, ThreadComments } from './PullFiles';
import { PullLabels } from './PullLabels';
import { PullMerge } from './PullMerge';
import { PullReadyButton, PullStatusMenu } from './PullReady';
import { PullSkeleton } from './PullSkeleton';
import { PullStack } from './PullStack';
import { PullTicket } from './PullTicket';
import { github, pullDiffOptions, pullOptions, pullParam } from './queries';
import { quoteMarkdown, selectedIn } from './quote';
import { ReviewDialog } from './ReviewDialog';
import { Reviewers } from './Reviewers';
import { usePullStatus } from './usePullStatus';
import { useResolveThreads } from './useResolveThreads';
import { useStuck } from './useStuck';
import '@/web/panels/assets/panels.css';
import './assets/github.css';

const ROUTE = '/_workspace/github/$owner/$repo/pull/$number';

const COMMENT_REVIEWS = {
  approved: 'approved these changes',
  changes: 'requested changes',
  commented: 'reviewed',
} as const;

type TimelineEntry =
  | { kind: 'comment'; at: string; comment: GithubComment }
  | { kind: 'thread'; at: string; thread: GithubThread };

const timeline = (detail: GithubPullDetail): TimelineEntry[] =>
  [
    ...detail.comments.map((comment) => ({
      kind: 'comment' as const,
      at: comment.createdAt,
      comment,
    })),
    ...detail.threads.map((thread) => ({
      kind: 'thread' as const,
      at: thread.comments[0]?.createdAt ?? '',
      thread,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

// Workflow reports (coverage, previews, bundle sizes) stay folded until opened.
const COLLAPSED_AUTHORS = new Set(['github-actions', 'github-actions[bot]']);

const CommentHeading: FC<{ comment: GithubComment }> = ({ comment }) => (
  <>
    <Avatar login={comment.author} avatar={comment.avatar} />
    <strong>{comment.author}</strong>
    <span>{comment.review ? COMMENT_REVIEWS[comment.review] : 'commented'}</span>
    <time dateTime={comment.createdAt} title={displayTime(comment.createdAt)}>
      {relativeTime(comment.createdAt)}
    </time>
  </>
);

type CommentCardProps = {
  comment: GithubComment;
  pull: Pick<GithubPull, 'repository' | 'number'>;
  /** Quotes the comment, or what's selected in it, into the reply; left out once it's closed. */
  onQuote?: (quote: string) => void;
};

const CommentCard: FC<CommentCardProps> = ({ comment, onQuote, pull }) => {
  const card = useRef<HTMLElement>(null);
  // Read as the press starts, before the press can clear what was selected.
  const selected = useRef<string>(undefined);

  const body = comment.body.trim() && (
    <Markdown html imagePolicy={pull} className="feed-card-body" text={comment.body} />
  );

  if (COLLAPSED_AUTHORS.has(comment.author) && body)
    return (
      <details className="feed-card feed-card-collapsible">
        <summary className="feed-card-heading">
          <CommentHeading comment={comment} />
        </summary>
        {body}
      </details>
    );

  return (
    <article ref={card} className="feed-card" data-review={comment.review}>
      <header className="feed-card-heading">
        <CommentHeading comment={comment} />
        {onQuote && body && (
          <IconButton
            label="Quote reply"
            className="feed-card-action"
            onPressStart={() => {
              selected.current = selectedIn(card.current);
            }}
            onPress={() => onQuote(quoteMarkdown(selected.current ?? comment.body))}
          >
            <Reply size={16} />
          </IconButton>
        )}
      </header>
      {body}
    </article>
  );
};

type ThreadCardProps = {
  thread: GithubThread;
  pull: CommentCardProps['pull'];
  onResolve: (thread: string) => void;
};

const ThreadCard: FC<ThreadCardProps> = ({ thread, pull, onResolve }) => (
  <article className="feed-card feed-thread">
    <header className="feed-card-heading">
      <MessageSquare size={16} aria-hidden="true" />
      <span className="mono feed-thread-path">
        {thread.path}:{thread.startLine ? `${thread.startLine}–` : ''}
        {thread.line}
      </span>
      {thread.resolved && <span className="badge">Resolved</span>}
      {thread.outdated && <span className="badge">Outdated</span>}
      {thread.resolvable && (
        <ResolveThreadButton className="feed-card-action" onPress={() => onResolve(thread.id)} />
      )}
    </header>
    <ThreadComments thread={thread} pull={pull} />
  </article>
);

// People already in the conversation, for @mentions; GitHub links and notifies them.
const participants = (detail: GithubPullDetail) =>
  [
    ...new Set([
      detail.pull.author,
      ...detail.comments.map((comment) => comment.author),
      ...detail.threads.flatMap((thread) => thread.comments.map((comment) => comment.author)),
    ]),
  ].filter((login) => login && login !== detail.viewer);

// GitHub links and notifies the people a comment or description mentions.
const mentionsOf = (repository: string, number: number, people: string[]) => ({
  key: ['github', 'people', repository, number, people],
  load: async (query: string) =>
    people
      .filter((login) => login.toLowerCase().includes(query.toLowerCase()))
      .map((login) => ({
        id: login,
        label: login,
        icon: <Initials name={login} />,
        markdown: `@${login}`,
      })),
});

const checkSummary = (checks: GithubCheck[]) => {
  const failed = checks.filter((check) => check.state === 'failed').length;
  const running = checks.filter((check) => check.state === 'running').length;
  const passed = checks.filter((check) => check.state === 'passed').length;

  if (failed) return `${failed} failing`;

  if (running) return `${running} running`;

  return `${passed} of ${checks.length} passed`;
};

type PullRoute = {
  owner: string;
  repo: string;
  number: string;
  repository: string;
  pullNumber: number;
};

const useFullScreen = () => {
  const [expanded, setExpanded] = useState(false);

  // Escape leaves full screen; the review dialog handles its own Escape first.
  useEffect(() => {
    if (!expanded) return;

    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setExpanded(false);
    };

    window.addEventListener('keydown', leave);

    return () => window.removeEventListener('keydown', leave);
  }, [expanded]);

  return [expanded, setExpanded] as const;
};

const usePullPage = () => {
  const { owner, repo, number } = useParams({ from: ROUTE });
  const { tab = 'conversation', file, line } = useSearch({ from: ROUTE });
  const repository = `${owner}/${repo}`;
  const pullNumber = Number(number);
  const client = useQueryClient();
  const detail = useQuery(pullOptions(repository, pullNumber));
  const status = usePullStatus(repository, pullNumber);
  const chat = usePullChat(detail.data);

  // Read now for this page, then left stale so coming back from GitHub reads what changed there.
  const openGithub = () => {
    void detail.refetch().then(() =>
      client.invalidateQueries({
        queryKey: pullOptions(repository, pullNumber).queryKey,
        exact: true,
        refetchType: 'none',
      }),
    );
  };

  // Read behind the conversation, so Files opens at once and its tab shows the count.
  const files = useQuery({
    ...pullDiffOptions(repository, pullNumber, detail.data?.pull.updatedAt),
    enabled: detail.isSuccess,
  });

  const draft = useReviewDraft(`github:${repository}#${number}`);
  const head = detail.data?.merge.head;

  // Comments pin the review to the commit they were written against, so a push while the owner
  // drafts can't move the review onto code they never saw.
  const review: ReviewDraftState = {
    ...draft,
    save: (comment) => draft.save(comment, head),
  };

  const [reviewing, setReviewing] = useState(false);
  const [expanded, setExpanded] = useFullScreen();
  const route: PullRoute = { owner, repo, number, repository, pullNumber };

  return {
    route,
    tab,
    arrival: { file, line },
    detail,
    files,
    review,
    reviewing,
    setReviewing,
    expanded,
    setExpanded,
    status,
    chat,
    openGithub,
  };
};

type PullPageState = ReturnType<typeof usePullPage>;

type PullTab = PullPageState['tab'];

const PullCrumbs: FC<{ route: PullRoute }> = ({ route }) => (
  <nav className="page-crumbs" aria-label="Breadcrumbs">
    <Link to="/github">GitHub</Link>
    <span aria-hidden="true">/</span>
    <span className="mono">{route.repository}</span>
    <span aria-hidden="true">/</span>
    <span>#{route.number}</span>
  </nav>
);

// The open tab's own shape while the pull request loads: its diff or its checks.
const PANEL_SKELETONS: Partial<Record<PullTab, ReactNode>> = {
  files: (
    <div className="pull-panel-frame pull-files diff-dialog">
      <DiffSkeleton label="Reading the diff" />
    </div>
  ),
  checks: (
    <div className="pull-panel-frame">
      <div className="pull-panel checks-dialog pull-checks">
        <header className="checks-heading">
          <div>
            <h2>Checks</h2>
          </div>
        </header>
        <ChecksSkeleton label="Reading checks" />
      </div>
    </div>
  ),
};

// The page as it opens, with the open tab's own shape: its conversation, diff or checks.
const PullPageSkeleton: FC<{ route: PullRoute; tab: PullTab }> = ({ route, tab }) => (
  <PullSkeleton tabs={<PullTabs route={route} tab={tab} />}>{PANEL_SKELETONS[tab]}</PullSkeleton>
);

export const PullPage: FC = () => {
  const {
    route,
    tab,
    arrival,
    detail,
    files,
    review,
    reviewing,
    setReviewing,
    expanded,
    setExpanded,
    status,
    chat,
    openGithub,
  } = usePullPage();

  const pending = review.draft.comments.length;
  // A status change shows everywhere on the page before GitHub answers.
  const data = detail.data && status.show(detail.data);

  return (
    <section className="page page-wide pull-page" aria-labelledby="pull-title">
      <PullCrumbs route={route} />
      {detail.isPending && <PullPageSkeleton route={route} tab={tab} />}
      {detail.error && <QueryErrorNotice query={detail} />}
      {data && (
        <>
          {/* The diff follows the pull request's last update, so reading the details again is enough. */}
          <PullHeader
            data={data}
            status={status}
            pending={pending}
            refreshing={detail.isFetching || files.isFetching}
            onRefresh={() => {
              void detail.refetch();
            }}
            onOpenGithub={openGithub}
            onReview={() => setReviewing(true)}
            chat={chat}
          />
          <PullTabs route={route} tab={tab} data={data} files={files} />
          <PullTabPanel
            route={route}
            tab={tab}
            arrival={arrival}
            chat={chat}
            data={data}
            files={files}
            status={status}
            review={review}
            expanded={expanded}
            onExpand={setExpanded}
          />
          {pending > 0 && tab !== 'files' && (
            <PendingReview pending={pending} onReview={() => setReviewing(true)} />
          )}
          <ReviewDialog
            repository={route.repository}
            number={route.pullNumber}
            head={review.draft.head ?? data.merge.head}
            ownPull={data.viewer === data.pull.author}
            review={review}
            isOpen={reviewing}
            onOpenChange={setReviewing}
          />
        </>
      )}
    </section>
  );
};

type ExpandToggleProps = {
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
};

const ExpandToggle: FC<ExpandToggleProps> = ({ expanded, onExpand }) => (
  <IconButton
    label={expanded ? 'Exit full screen' : 'Full screen'}
    aria-pressed={expanded}
    onPress={(event) => morph(event.target.closest('.pull-panel-frame'), () => onExpand(!expanded))}
  >
    {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
  </IconButton>
);

// What the author did with the branch, as GitHub says it once a pull request is merged or closed.
const MERGE_VERBS = {
  open: 'wants to merge',
  merged: 'merged',
  closed: 'wanted to merge',
} as const satisfies Record<GithubPullDetail['pull']['state'], string>;

type PullHeaderProps = {
  data: GithubPullDetail;
  status: PullPageState['status'];
  pending: number;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenGithub: () => void;
  onReview: () => void;
  chat: PullChat;
};

const PullHeader: FC<PullHeaderProps> = ({
  data: { pull, editable },
  status,
  pending,
  refreshing,
  onRefresh,
  onOpenGithub,
  onReview,
  chat,
}) => (
  <header className="pull-header">
    <div className="pull-header-text">
      <h1 id="pull-title">
        {pull.title} <span className="pull-number">#{pull.number}</span>
      </h1>
      <div className="pull-header-meta">
        {/* Phones put refresh beside the status, where the title leaves room, so the actions fit. */}
        <div className="pull-status-row">
          <PullStatusMenu data={{ pull, editable }} status={status} />
          <span className="pull-refresh-phone">
            <RefreshButton
              label="Refresh pull request"
              fetching={refreshing}
              onRefresh={onRefresh}
            />
          </span>
        </div>
        <span>
          <strong>{pull.author}</strong> {MERGE_VERBS[pull.state]}{' '}
          <code className="branch-chip">{pull.branch}</code> into{' '}
          <code className="branch-chip">{pull.base}</code>
        </span>
        <DiffStat additions={pull.additions} deletions={pull.deletions} />
        {pull.stack && <StackPlace stack={pull.stack} />}
        <time dateTime={pull.updatedAt} title={displayTime(pull.updatedAt)}>
          updated {relativeTime(pull.updatedAt)}
        </time>
      </div>
    </div>
    <div className="page-actions">
      <span className="pull-refresh-wide">
        <RefreshButton label="Refresh pull request" fetching={refreshing} onRefresh={onRefresh} />
      </span>
      <Button className="button" isDisabled={chat.pending} onPress={chat.chat}>
        <MessageSquare size={16} />
        Ask Visor
      </Button>
      <a className="button" href={pull.url} target="_blank" rel="noreferrer" onClick={onOpenGithub}>
        <GithubIcon size={16} />
        GitHub
      </a>
      {pull.state === 'open' && (
        <Button className="button button-primary" onPress={() => onReview()}>
          <PencilLine size={16} />
          Review{pending ? ` (${pending})` : ''}
        </Button>
      )}
    </div>
  </header>
);

type PullTabsProps = {
  route: PullRoute;
  tab: PullTab;
  /** Left out while the pull request loads; the tabs work, with bones for their counts. */
  data?: GithubPullDetail;
  /** The diff, which counts the files; left out while the pull request loads. */
  files?: { data?: readonly unknown[]; isPending: boolean };
};

const PullTabs: FC<PullTabsProps> = ({ route, tab, data, files }) => {
  const { owner, repo, number } = route;
  const { ref, stuck } = useStuck<HTMLElement>();

  const tabs = [
    {
      id: 'conversation',
      label: 'Conversation',
      icon: MessageSquare,
      count: data?.comments.length,
      reading: !data,
    },
    {
      id: 'files',
      label: 'Files',
      icon: FileDiff,
      count: files?.data?.length,
      reading: files?.isPending ?? true,
    },
    {
      id: 'checks',
      label: 'Checks',
      icon: ListChecks,
      count: data?.checks.length,
      reading: !data,
    },
  ] as const;

  return (
    <nav
      ref={ref}
      className="page-underline-tabs pull-tabs"
      aria-label="Pull request sections"
      data-stuck={stuck || undefined}
      {...{ [VIM.tabs]: true }}
    >
      {/* Pinned on a wide screen, the tabs take the title along once the header scrolls away. */}
      {data && (
        <span className="pull-tabs-title" aria-hidden="true">
          <PullStateIcon pull={data.pull} size={16} />
          <span className="pull-tabs-name">{data.pull.title}</span>
          <span className="pull-number">#{data.pull.number}</span>
        </span>
      )}
      {tabs.map((item) => {
        const Icon = item.icon;

        return (
          <Link
            key={item.id}
            to="/github/$owner/$repo/pull/$number"
            params={{ owner, repo, number }}
            search={(previous) => ({
              ...previous,
              tab: item.id === 'conversation' ? undefined : item.id,
            })}
            activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
            aria-current={tab === item.id ? 'page' : undefined}
          >
            <Icon size={16} aria-hidden="true" />
            {item.label}
            {item.count !== undefined && <span className="subtle-count">{item.count}</span>}
            {item.count === undefined && item.reading && <CountBone />}
          </Link>
        );
      })}
    </nav>
  );
};

type PullTabPanelProps = Pick<
  PullPageState,
  'files' | 'review' | 'expanded' | 'status' | 'arrival' | 'chat'
> & {
  route: PullRoute;
  tab: PullTab;
  data: GithubPullDetail;
  onExpand: (expanded: boolean) => void;
};

const PullTabPanel: FC<PullTabPanelProps> = ({
  route,
  tab,
  arrival,
  chat,
  data,
  files,
  review,
  status,
  expanded,
  onExpand,
}) => {
  // A resolved thread shows so in the conversation and on the diff before GitHub answers.
  const resolving = useResolveThreads(data.pull, data.threads);
  const shown = { ...data, threads: resolving.threads };

  return (
    <>
      {/* Kept mounted on the other tabs, so an unsent comment or description edit survives them. */}
      <div className="page-columns" hidden={tab !== 'conversation'}>
        <ConversationFeed route={route} data={shown} onResolve={resolving.resolve} />
        <PullAside route={route} data={data} status={status} />
      </div>
      {tab === 'files' && (
        <PullFiles
          query={files}
          review={review}
          threads={shown.threads}
          onResolve={resolving.resolve}
          pull={data.pull}
          arrival={arrival}
          expanded={expanded}
          onNavigate={() => onExpand(false)}
          toolbar={
            <>
              <GuidedReviewButton chat={chat} />
              <ExpandToggle expanded={expanded} onExpand={onExpand} />
            </>
          }
        />
      )}
      {tab === 'checks' && (
        <div
          className="pull-panel-frame pull-checks-frame"
          data-expanded={expanded || undefined}
          data-popup={expanded || undefined}
        >
          <ExpandedRail active={expanded} onNavigate={() => onExpand(false)} />
          <div className="expanded-view-content">
            <PullChecks
              repository={route.repository}
              checks={data.checks}
              toolbar={<ExpandToggle expanded={expanded} onExpand={onExpand} />}
            />
          </div>
        </div>
      )}
    </>
  );
};

type PullSectionProps = {
  route: PullRoute;
  data: GithubPullDetail;
};

const ConversationFeed: FC<PullSectionProps & Pick<ThreadCardProps, 'onResolve'>> = ({
  route,
  data,
  onResolve,
}) => {
  const reply = useReplyBox();
  const open = data.pull.state === 'open';
  const feed = useRef<HTMLDivElement>(null);

  // Kept for the next visit's skeleton, whose cards are then as many and as tall.
  useRememberPull(feed, pullKey(route.owner, route.repo, route.number), 'feed');

  return (
    <div ref={feed} className="feed" {...{ [VIM.pane]: true }}>
      <PullDescription
        repository={route.repository}
        number={route.pullNumber}
        data={data}
        mentions={mentionsOf(route.repository, route.pullNumber, participants(data))}
      />
      {timeline(data).map((entry, index) =>
        entry.kind === 'comment' ? (
          <CommentCard
            // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Timeline entries carry no id; they keep their order and only grow.
            key={`comment:${index}`}
            comment={entry.comment}
            pull={data.pull}
            onQuote={open ? reply.quote : undefined}
          />
        ) : (
          <ThreadCard
            // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Timeline entries carry no id; they keep their order and only grow.
            key={`thread:${index}`}
            thread={entry.thread}
            pull={data.pull}
            onResolve={onResolve}
          />
        ),
      )}
      {open && (
        <FeedComposer
          reply={reply}
          post={(body) =>
            call(
              github.pulls[':owner'][':name'][':number'].comments.$post({
                param: pullParam(route.repository, route.pullNumber),
                json: { body },
              }),
            )
          }
          queryKey={pullOptions(route.repository, route.pullNumber).queryKey}
          maxLength={65_000}
          placeholder="Comment on this pull request, and type @ to mention someone"
          mentions={mentionsOf(route.repository, route.pullNumber, participants(data))}
        />
      )}
    </div>
  );
};

const MERGE_ICONS = { open: GitBranch, merged: GitMerge, closed: GitPullRequestClosed };

const MergeStatus: FC<{ data: GithubPullDetail }> = ({ data }) => {
  const fact = mergeFact(data.pull, data.merge);
  const Icon = MERGE_ICONS[fact.state];

  return (
    <p
      className="aside-fact pull-merge-status"
      data-state={fact.state}
      data-conflicting={fact.conflicting || undefined}
    >
      <Icon size={15} aria-hidden="true" />
      <span>{fact.text}</span>
      {fact.commit && (
        <code title={data.merge.merged?.commit}>
          <span className="sr-only">Merge commit </span>
          {fact.commit}
        </code>
      )}
    </p>
  );
};

const PullAside: FC<PullSectionProps & Pick<PullPageState, 'status'>> = ({
  route,
  data,
  status,
}) => {
  const { owner, repo, number } = route;
  const ticket = pullTicket(data.pull, useLinkedProjectKeys());
  const aside = useRef<HTMLElement>(null);

  // Kept for the next visit's skeleton, which draws the same sections at the same heights.
  useRememberPull(aside, pullKey(owner, repo, number), 'sections');

  return (
    <aside
      ref={aside}
      className="page-aside"
      aria-label="About this pull request"
      {...{ [VIM.list]: 'controls' }}
    >
      <Reviewers
        reviewers={data.reviewers}
        review={data.pull.review}
        repository={route.repository}
        number={data.pull.number}
        author={data.pull.author}
        open={data.pull.state === 'open'}
      />
      <PullLabels
        repository={route.repository}
        number={data.pull.number}
        labels={data.pull.labels}
        editable={data.labelable}
      />
      {data.stack && (
        <PullStack stack={data.stack} owner={owner} repo={repo} current={route.pullNumber} />
      )}
      <section className="page-aside-section">
        <h2>Checks</h2>
        <Link
          className="aside-link"
          to="/github/$owner/$repo/pull/$number"
          params={{ owner, repo, number }}
          search={(previous) => ({ ...previous, tab: 'checks' })}
        >
          <CiStatusIcon state={data.pull.checks} />
          {data.checks.length ? checkSummary(data.checks) : 'No checks yet'}
        </Link>
      </section>
      <section className="page-aside-section">
        <h2>Merge</h2>
        <MergeStatus data={data} />
        <PullReadyButton data={data} status={status} />
        <PullMerge
          repository={route.repository}
          pull={data.pull}
          merge={data.merge}
          stack={data.stack}
        />
      </section>
      {ticket && <PullTicket ticket={ticket} />}
      <LinkedItems target={{ kind: 'pull', url: data.pull.url, repository: route.repository }} />
    </aside>
  );
};

type PendingReviewProps = {
  pending: number;
  onReview: () => void;
};

const PendingReview: FC<PendingReviewProps> = ({ pending, onReview }) => (
  <p className="pull-pending" role="status" {...PINNED_BAR}>
    {pending} pending review {pending === 1 ? 'comment' : 'comments'}.{' '}
    <Button className="text-button" onPress={() => onReview()}>
      Finish your review
    </Button>
  </p>
);
