import type { FileDiffMetadata } from '@pierre/diffs';
import type { UseQueryResult } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import type { GithubPull, GithubThread } from '@visor/shared/github/github';
import { Button } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { Check, ListOrdered, MessageSquarePlus, Undo2 } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { DiffBrowser } from '~/web/diff/DiffBrowser';
import type { DiffThread } from '~/web/diff/DiffBrowser';
import { Markdown } from '~/web/shared/markdown/Markdown';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import type { ReviewDraftState } from '~/web/shared/review/draft';
import { ExpandedRail } from '~/web/shell/ExpandedNavigation';

import { Avatar } from './parts';
import type { PullChat } from './pull-chat';
import { usePullSendNow } from './pull-send';
import { usePullViewed } from './pull-viewed';

type ThreadCommentsProps = {
  thread: GithubThread;
  pull: Pick<GithubPull, 'repository' | 'number'>;
};

export const ThreadComments: FC<ThreadCommentsProps> = ({ thread, pull }) => (
  <div className="thread-comments">
    {thread.comments.map((comment, index) => (
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- GitHub comments carry no id here; created time plus position is unique and the list only grows.
      <div className="thread-comment" key={`${comment.createdAt}:${index}`}>
        <div className="thread-comment-heading">
          <Avatar login={comment.author} avatar={comment.avatar} />
          <strong>{comment.author}</strong>
          <time dateTime={comment.createdAt}>{relativeTime(comment.createdAt)}</time>
        </div>
        <Markdown html imagePolicy={pull} text={comment.body} />
      </div>
    ))}
  </div>
);

export type ResolveThread = (thread: string, resolved: boolean) => void;

type ResolveThreadButtonProps = {
  className?: string;
  thread: GithubThread;
  onResolve: ResolveThread;
};

export const ResolveThreadButton: FC<ResolveThreadButtonProps> = ({
  className,
  thread,
  onResolve,
}) =>
  thread.resolvable || thread.unresolvable ? (
    <Button
      className={`button button-quiet thread-resolve ${className ?? ''}`}
      onPress={() => onResolve(thread.id, thread.resolvable)}
    >
      {thread.resolvable ? (
        <Check size={15} aria-hidden="true" />
      ) : (
        <Undo2 size={15} aria-hidden="true" />
      )}
      {thread.resolvable ? 'Resolve' : 'Unresolve'}
    </Button>
  ) : null;

// Outdated threads point at lines that moved, so only current ones sit on the diff.
const diffThreads = (
  threads: GithubThread[],
  pull: ThreadCommentsProps['pull'],
  onResolve: ResolveThread,
): DiffThread[] =>
  threads
    .filter((thread) => !thread.outdated)
    .map((thread, index) => ({
      id: `${thread.path}:${thread.line}:${index}`,
      file: thread.path,
      side: thread.side,
      line: thread.line,
      content: (
        <>
          {thread.resolved && <span className="badge">Resolved</span>}
          <ThreadComments thread={thread} pull={pull} />
          {(thread.resolvable || thread.unresolvable) && (
            <div className="thread-actions">
              <ResolveThreadButton thread={thread} onResolve={onResolve} />
            </div>
          )}
        </>
      ),
    }));

const PullFilesHint: FC = () => (
  <span className="pull-files-hint">
    <MessageSquarePlus size={16} aria-hidden="true" />
    {/* A phone has room for the gist on the toolbar's one row. */}
    <span className="pull-files-hint-long">
      Select lines to comment. Comments wait until you submit the review.
    </span>
    <span className="pull-files-hint-short">Tap lines to comment</span>
  </span>
);

export const GuidedReviewButton: FC<{ chat: PullChat }> = ({ chat }) => (
  <Button className="button button-quiet" isDisabled={chat.pending} onPress={chat.guide}>
    <ListOrdered size={16} aria-hidden="true" />
    Guided review
  </Button>
);

type PullFilesProps = {
  query: UseQueryResult<FileDiffMetadata[]>;
  review: ReviewDraftState;
  threads: GithubThread[];
  onResolve: ResolveThread;
  pull: Pick<GithubPull, 'repository' | 'number' | 'url'>;
  arrival?: { file?: string; line?: number };
  expanded: boolean;
  toolbar?: ReactNode;
  onNavigate: () => void;
};

export const PullFiles: FC<PullFilesProps> = ({
  query,
  review,
  threads,
  onResolve,
  pull,
  arrival,
  expanded,
  toolbar,
  onNavigate,
}) => {
  const sending = usePullSendNow(pull);
  const viewed = usePullViewed(pull);

  return (
    <div
      className="pull-panel-frame pull-files diff-dialog"
      data-expanded={expanded || undefined}
      data-popup={expanded || undefined}
    >
      <ExpandedRail active={expanded} onNavigate={onNavigate} />
      <div className="expanded-view-content">
        <DiffBrowser
          files={query.data ?? []}
          firstFile={arrival?.file}
          firstLine={arrival?.line}
          scope="branch"
          fullScreen={expanded}
          review={review}
          ready={query.isSuccess}
          threads={diffThreads(threads, pull, onResolve)}
          sendNow={sending.sendNow}
          viewed={viewed}
          toolbar={<PullFilesHint />}
          trailing={toolbar}
          notices={
            query.error && (
              <div className="diff-inline-error">
                <QueryErrorNotice query={query} />
              </div>
            )
          }
          pending={query.isPending}
          skeleton={<DiffSkeleton label="Reading the diff" />}
          empty={
            <div className="diff-notice">
              <h3>No changes</h3>
              <p>This pull request has no text changes to show.</p>
            </div>
          }
        />
      </div>
    </div>
  );
};
