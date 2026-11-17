import type { FileDiffMetadata } from '@pierre/diffs';
import type { UseQueryResult } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import type { GithubPull, GithubThread } from '@visor/shared/github';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Check, ListOrdered, MessageSquarePlus } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { DiffBrowser, type DiffThread } from '@/web/diff/DiffBrowser';
import { Markdown } from '@/web/shared/markdown/Markdown';
import type { ReviewDraftState } from '@/web/shared/review/draft';
import { ExpandedRail } from '@/web/shell/ExpandedNavigation';

import { Avatar } from './parts';
import type { PullChat } from './pull-chat';
import { usePullSendNow } from './pull-send';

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

type ResolveThreadButtonProps = {
  className?: string;
  onPress: () => void;
};

/** Resolves a review thread on GitHub, like its own Resolve conversation button. */
export const ResolveThreadButton: FC<ResolveThreadButtonProps> = ({ className, onPress }) => (
  <Button className={`button button-quiet thread-resolve ${className ?? ''}`} onPress={onPress}>
    <Check size={15} aria-hidden="true" />
    Resolve
  </Button>
);

// Outdated threads point at lines that moved, so only current ones sit on the diff.
const diffThreads = (
  threads: GithubThread[],
  pull: ThreadCommentsProps['pull'],
  onResolve: (thread: string) => void,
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
          {thread.resolvable && (
            <div className="thread-actions">
              <ResolveThreadButton onPress={() => onResolve(thread.id)} />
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

/** Opens the pull request's guided review in a side chat, starting it the first time. */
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
  onResolve: (thread: string) => void;
  pull: Pick<GithubPull, 'repository' | 'number' | 'url'>;
  /** The file and line to open at, from a link. */
  arrival?: { file?: string; line?: number };
  expanded: boolean;
  /** Extra controls, such as the full screen toggle. */
  toolbar?: ReactNode;
  onNavigate: () => void;
};

// The pull request's diff: existing threads inline, and selected lines start review comments,
// which can also go to a conversation at once.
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

  return (
    <div className="pull-panel-frame pull-files diff-dialog" data-expanded={expanded || undefined}>
      <ExpandedRail active={expanded} onNavigate={onNavigate} />
      <div className="expanded-view-content">
        <DiffBrowser
          files={query.data ?? []}
          firstFile={arrival?.file}
          firstLine={arrival?.line}
          scope="branch"
          review={review}
          ready={query.isSuccess}
          threads={diffThreads(threads, pull, onResolve)}
          sendNow={sending.sendNow}
          toolbar={<PullFilesHint />}
          trailing={toolbar}
          notices={
            <>
              {query.isPending && <DiffSkeleton label="Reading the diff" />}
              {query.error && (
                <div className="diff-inline-error">
                  <ErrorNotice
                    retry={() => {
                      void query.refetch();
                    }}
                  >
                    {errorText(query.error)}
                  </ErrorNotice>
                </div>
              )}
            </>
          }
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
