import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import {
  type JiraComment,
  type JiraIssueDetail,
  type JiraPerson,
  mentionMarkdown,
} from '@visor/shared/jira-panel';
import { call, errorText } from '@visor/ui/api';
import { JiraIcon } from '@visor/ui/BrandIcons';
import { Button, CopyButton, RefreshButton } from '@visor/ui/controls';
import { displayTime, relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Link2, Play, Reply } from 'lucide-react';
import { type FC } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { ticketPullsOptions } from '@/web/github/queries';
import { TicketPulls } from '@/web/github/TicketPulls';
import { FeedComposer } from '@/web/panels/FeedComposer';
import { LinkedItems } from '@/web/panels/LinkedItems';
import { DetailPageSkeleton } from '@/web/panels/PageSkeletons';
import { useReplyBox } from '@/web/panels/useReplyBox';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { WorkspaceRuntimeChoice } from '@/web/runs/WorkspaceRuntimeChoice';
import { Markdown } from '@/web/shared/markdown/Markdown';

import { AssigneePicker, StatusMenu } from './IssueControls';
import { JiraStatus } from './JiraStatus';
import { PersonAvatar } from './PersonAvatar';
import { issueOptions, issues, readAssignable } from './queries';
import { useStartJira } from './useStartJira';
import '@/web/panels/assets/panels.css';
import './assets/jira.css';

// Starting runs the staged workflow; only unstarted tickets assigned to you in an in-progress lane
// can start.
const StartTicket: FC<{ issue: JiraIssueDetail }> = ({ issue }) => {
  const startable = useDashboardPart(({ jira }) =>
    Boolean(jira.candidates?.some((candidate) => candidate.key === issue.key)),
  ).data;

  const [, select] = useSelectedTicket();
  const start = useStartJira(issue.key, select);

  if (!startable) return null;

  return (
    <>
      <WorkspaceRuntimeChoice
        value={start.workspaceRuntime}
        onChange={start.setWorkspaceRuntime}
        isDisabled={start.pending}
      />
      <Button className="button button-primary" onPress={start.start} isDisabled={start.pending}>
        <Play size={16} />
        {start.pending ? 'Starting…' : 'Start in Development'}
      </Button>
    </>
  );
};

const Fact: FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="aside-fact-row">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const Person: FC<{ person?: JiraPerson }> = ({ person }) =>
  person ? (
    <span className="aside-person">
      <PersonAvatar person={person} />
      {person.name}
    </span>
  ) : (
    <span className="panel-muted">Unassigned</span>
  );

// Jira's API has no threads, so a reply quotes the comment and mentions its author.
const replyDraft = (comment: JiraComment) => {
  const quote = comment.body
    .trim()
    .split('\n')
    .slice(0, 6)
    .map((line) => `> ${line}`.trimEnd())
    .join('\n');

  return `${quote}\n\n${comment.author ? `${mentionMarkdown(comment.author)} ` : ''}`;
};

const CommentCard: FC<{ comment: JiraComment; onReply: () => void }> = ({ comment, onReply }) => (
  <article className="feed-card">
    <header className="feed-card-heading">
      <PersonAvatar person={comment.author} />
      <strong>{comment.author?.name ?? 'Someone'}</strong>
      <span>commented</span>
      <time dateTime={comment.created} title={displayTime(comment.created)}>
        {relativeTime(comment.created)}
      </time>
      <Button className="text-button feed-card-action" onPress={onReply}>
        <Reply size={15} aria-hidden="true" />
        Reply
      </Button>
    </header>
    <Markdown className="feed-card-body" text={comment.body} />
  </article>
);

// A Jira issue on its own page: description, subtasks and comments, with its details and linked work.
export const IssuePage: FC = () => {
  const { key } = useParams({ from: '/_workspace/jira/$key' });
  const client = useQueryClient();
  const query = useQuery(issueOptions(key));

  const issue = query.data;
  const reply = useReplyBox();

  return (
    <section className="page page-wide" aria-labelledby="issue-title">
      <nav className="page-crumbs" aria-label="Breadcrumbs">
        <Link to="/jira">Jira</Link>
        <span aria-hidden="true">/</span>
        <span className="mono">{key}</span>
      </nav>
      {query.isPending && (
        <DetailPageSkeleton label="Reading the issue" feed={[3, 2, 1]} aside={['Details']} />
      )}
      {query.error && (
        <ErrorNotice
          retry={() => {
            void query.refetch();
          }}
        >
          {errorText(query.error)}
        </ErrorNotice>
      )}
      {issue && (
        <>
          <IssueHeader
            issue={issue}
            refreshing={query.isFetching}
            onRefresh={() => {
              void query.refetch();
              void client.invalidateQueries({ queryKey: ticketPullsOptions(key).queryKey });
            }}
          />
          <div className="page-columns">
            <IssueFeed issue={issue} reply={reply} />
            <IssueAside issue={issue} />
          </div>
        </>
      )}
    </section>
  );
};

type IssueProps = { issue: JiraIssueDetail };

type IssueHeaderProps = IssueProps & { refreshing: boolean; onRefresh: () => void };

const IssueKey: FC<Pick<IssueProps, 'issue'>> = ({ issue }) => (
  <span className="issue-key">
    <span className="mono">{issue.key}</span>
    <CopyButton label="Copy ticket key" value={issue.key} />
    {issue.url && (
      <CopyButton
        label="Copy ticket link"
        value={issue.url}
        icon={<Link2 size={15} aria-hidden="true" />}
      />
    )}
  </span>
);

const IssueHeader: FC<IssueHeaderProps> = ({ issue, refreshing, onRefresh }) => (
  <header className="pull-header">
    <div className="pull-header-text">
      <h1 id="issue-title">{issue.summary}</h1>
      <div className="pull-header-meta">
        <StatusMenu issue={issue} />
        {issue.type && <span>{issue.type}</span>}
        <IssueKey issue={issue} />
        <span>updated {relativeTime(issue.updated)}</span>
      </div>
    </div>
    <div className="page-actions">
      <RefreshButton label="Refresh issue" fetching={refreshing} onRefresh={onRefresh} />
      {issue.url && (
        <a className="button" href={issue.url} target="_blank" rel="noreferrer">
          <JiraIcon size={16} colored />
          Jira
        </a>
      )}
      <StartTicket issue={issue} />
    </div>
  </header>
);

type IssueFeedProps = IssueProps & { reply: ReturnType<typeof useReplyBox> };

const IssueFeed: FC<IssueFeedProps> = ({ issue, reply }) => (
  <div className="feed" {...{ [VIM.pane]: true }}>
    <article className="feed-card">
      <header className="feed-card-heading">
        <strong>Description</strong>
      </header>
      {issue.description.trim() ? (
        <Markdown className="feed-card-body" text={issue.description} />
      ) : (
        <p className="feed-card-body panel-muted">No description.</p>
      )}
    </article>
    {issue.subtasks.length > 0 && <IssueSubtasks issue={issue} />}
    <h2 className="feed-heading">
      Comments <span className="subtle-count">{issue.comments.length}</span>
    </h2>
    {issue.comments.map((comment, index) => (
      <CommentCard
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Fallback for comments without an id; the list only grows.
        key={comment.id || `${comment.created}:${index}`}
        comment={comment}
        onReply={() => reply.quote(replyDraft(comment))}
      />
    ))}
    {/* The owner's comment, written in Markdown with @mentions that Jira notifies. */}
    <FeedComposer
      reply={reply}
      post={(body) =>
        call(issues[':key'].comments.$post({ param: { key: issue.key }, json: { body } }))
      }
      queryKey={issueOptions(issue.key).queryKey}
      maxLength={32_000}
      placeholder="Comment, and type @ to mention someone"
      mentions={{
        key: ['jira', 'users', issue.key],
        load: async (query) =>
          (await readAssignable(issue.key, query)).map((person) => ({
            id: person.accountId,
            label: person.name,
            icon: <PersonAvatar person={person} size={20} />,
            markdown: mentionMarkdown(person),
          })),
      }}
    />
  </div>
);

const IssueSubtasks: FC<IssueProps> = ({ issue }) => (
  <section className="page-card" aria-labelledby="issue-subtasks">
    <header className="page-card-heading">
      <h2 id="issue-subtasks">Subtasks</h2>
      <span className="subtle-count">{issue.subtasks.length}</span>
    </header>
    <ul className="page-rows">
      {issue.subtasks.map((subtask) => (
        <li key={subtask.key}>
          <Link className="page-row" to="/jira/$key" params={{ key: subtask.key }}>
            <span className="mono jira-row-key">{subtask.key}</span>
            <span className="page-row-main">
              <span className="page-row-title">{subtask.summary}</span>
            </span>
            <JiraStatus status={subtask.status} category={subtask.statusCategory} />
          </Link>
        </li>
      ))}
    </ul>
  </section>
);

const IssueAside: FC<IssueProps> = ({ issue }) => (
  <aside className="page-aside" aria-label="Issue details" {...{ [VIM.list]: 'controls' }}>
    <section className="page-aside-section">
      <h2>Details</h2>
      <dl className="aside-facts">
        <Fact label="Assignee">
          <AssigneePicker issue={issue} />
        </Fact>
        <Fact label="Reporter">
          <Person person={issue.reporter} />
        </Fact>
        {issue.priority && <Fact label="Priority">{issue.priority}</Fact>}
        {issue.labels.length > 0 && (
          <Fact label="Labels">
            <span className="aside-labels">
              {issue.labels.map((label) => (
                <span key={label} className="badge">
                  {label}
                </span>
              ))}
            </span>
          </Fact>
        )}
      </dl>
    </section>
    <TicketPulls ticket={issue.key} />
    <LinkedItems target={{ kind: 'ticket', key: issue.key, summary: issue.summary }} />
  </aside>
);
