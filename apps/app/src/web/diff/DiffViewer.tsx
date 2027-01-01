import type { FileDiffMetadata } from '@pierre/diffs';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { DEFAULT_SCOPE, isNamedScope, scopeLabels } from '@visor/shared/git/diff-scopes';
import type { DiffScope, NamedDiffScope } from '@visor/shared/git/diff-scopes';
import { displayTime } from '@visor/shared/time/display-time';
import { RefreshIcon } from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { toast } from '@visor/ui/toasts/toast';
import { GitBranch } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { sendComment, sendToConversation } from '~/web/code/ask-agent';
import { useDirectoryComments } from '~/web/code/comment-threads';
import { useSendTarget } from '~/web/code/useSendTarget';
import { useSnapshot } from '~/web/data/snapshots';
import { useMacHost } from '~/web/phone-host/phone-host';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { useReviewDraft } from '~/web/shared/review/draft';

import { placeComments } from './comment-diff-threads';
import { DiffBrowser } from './DiffBrowser';
import type { DiffSendNow } from './DiffBrowser';
import type { PhoneDiff } from './phone-diff';
import { ReviewFooter } from './ReviewFooter';
import { usePhoneReview, useSendReview } from './send-review';
import { useDiffThreads } from './useDiffThreads';
import { useWorkspaceDiff } from './useWorkspaceDiff';

type DiffViewerProps = {
  ticketKey: string;
  file?: string;
  fullScreen?: boolean;
  phone?: PhoneDiff;
  scope?: DiffScope;
  onScope?: (scope: DiffScope) => void;
  scopePicker?: ReactNode;
};

type WorkspaceDiff = ReturnType<typeof useWorkspaceDiff>;

type Snapshot = NonNullable<WorkspaceDiff['data']>['snapshot'];

type DiffReviewOptions = {
  ticketKey: string;
  folder?: string;
  summary: string;
  phone?: PhoneDiff;
};

const useDiffReview = ({ ticketKey, folder: directory, summary, phone }: DiffReviewOptions) => {
  const client = useQueryClient();
  const review = useReviewDraft(ticketKey);
  const sendReview = useSendReview({ ticketKey, folder: directory, summary });

  usePhoneReview(phone, review, () => {
    if (review.draft.comments.length && !sendReview.isPending) sendReview.mutate(review.draft);
  });

  const sendNow = useMutation({
    mutationFn: () => sendToConversation(client, directory, { key: ticketKey, summary }, ''),
    // The comments wait for the next message. No Try again: what went would go twice.
    onError: (error) => toast.error("Couldn't send the comments now", { error }),
  });

  const { to, picker } = useSendTarget(directory ?? '', ticketKey);

  const inMessage: DiffSendNow = {
    target: <SendTarget summary={summary} />,
    saveLabel: 'Add to next message',
    send: (comment) => {
      review.save(comment);
      sendNow.mutate();
    },
  };

  const atOnce: DiffSendNow = {
    target: picker,
    saveLabel: 'Add to review',
    sendsFirst: true,
    send: async (comment) => {
      if (!directory) throw new Error('The conversation is still loading');

      await sendComment(client, directory, comment, to);
      review.remove(comment.id);
    },
  };

  return { review, sendNow: useMacHost() ? atOnce : inMessage };
};

const SendTarget: FC<{ summary: string }> = ({ summary }) => (
  <>
    <span>Send to</span>
    <strong title={summary}>{summary}</strong>
  </>
);

const useDiffWorkspace = ({ ticketKey, phone, scope: pickedScope, onScope }: DiffViewerProps) => {
  const [own, setOwn] = useState(DEFAULT_SCOPE);
  const scope = pickedScope ?? own;
  const setScope = onScope ?? setOwn;
  const query = useWorkspaceDiff(ticketKey, scope);
  const data = query.data?.snapshot;
  const snapshot = useSnapshot(ticketKey);
  const directory = snapshot.data?.ticket.workspace ?? snapshot.data?.ticket.repository;
  const summary = snapshot.data?.ticket.summary ?? ticketKey;
  const files = query.data?.files ?? NO_FILES;
  const comments = placeComments({ files, scope }, useDirectoryComments(directory));

  const threads = useDiffThreads(phone, {
    folder: directory,
    scope,
    files,
    unavailable: data?.available === false ? data.reason : undefined,
    comments,
    setScope,
    refetch: query.refetch,
  });

  return { scope, query, data, folder: directory, summary, files, threads };
};

export const DiffViewer: FC<DiffViewerProps> = (props) => {
  const { ticketKey, file, fullScreen, phone, scopePicker } = props;

  const {
    scope,
    query,
    data,
    folder: directory,
    summary,
    files,
    threads,
  } = useDiffWorkspace(props);

  const { review, sendNow } = useDiffReview({ ticketKey, folder: directory, summary, phone });

  return (
    <>
      <DiffBrowser
        files={files}
        firstFile={file}
        fullScreen={fullScreen}
        directory={directory}
        scope={scope}
        review={review}
        threads={threads}
        surface={phone?.surface}
        sendNow={sendNow}
        ready={data?.available === true}
        toolbar={<DiffScopeControls query={query} picker={scopePicker} />}
        notices={<DiffNotices query={query} data={data} scope={scope} />}
        pending={query.isPending}
        skeleton={<DiffSkeleton label="Reading workspace changes" />}
        empty={
          data?.available && (
            <DiffEmpty patch={data.patch} scope={scope} base={data.baseBranch ?? 'main'} />
          )
        }
      />
      {data?.available && data.untracked.length > 0 && <UntrackedFiles paths={data.untracked} />}
      {!phone && (
        <ReviewFooter
          ticketKey={ticketKey}
          review={review}
          directory={directory}
          summary={summary}
        />
      )}
    </>
  );
};

const NO_FILES: FileDiffMetadata[] = [];

const SCOPE_DESCRIPTIONS: Record<NamedDiffScope, (base: string) => string> = {
  working: () => 'Staged and unstaged tracked changes against HEAD',
  branch: () => 'Committed and uncommitted tracked changes since the merge base with main',
  base: (base) => `Committed and uncommitted tracked changes since the merge base with ${base}`,
};

const NO_CHANGES: Record<NamedDiffScope, (base: string) => string> = {
  working: () => 'The index and working tree match HEAD.',
  branch: () => 'No tracked changes since the merge base with main.',
  base: (base) => `No tracked changes since the merge base with ${base}.`,
};

const describe = (scope: DiffScope, base: string) =>
  isNamedScope(scope)
    ? SCOPE_DESCRIPTIONS[scope](base)
    : `Committed and uncommitted tracked changes since ${scopeLabels(scope).short}`;

const noChanges = (scope: DiffScope, base: string) =>
  isNamedScope(scope)
    ? NO_CHANGES[scope](base)
    : `No tracked changes since ${scopeLabels(scope).short}.`;

type DiffScopeControlsProps = {
  query: WorkspaceDiff;
  picker?: ReactNode;
};

const DiffScopeControls: FC<DiffScopeControlsProps> = ({ query, picker }) => (
  <>
    {picker}
    <Button
      className="button button-quiet diff-refresh"
      onPress={() => {
        void query.refetch();
      }}
      isDisabled={query.isFetching}
      aria-label="Refresh diff"
    >
      <RefreshIcon size={17} busy={query.isFetching} />
      <span className="diff-label">Refresh</span>
    </Button>
  </>
);

type DiffNoticesProps = {
  query: WorkspaceDiff;
  data?: Snapshot;
  scope: DiffScope;
};

const DiffNotices: FC<DiffNoticesProps> = ({ query, data, scope }) => (
  <>
    {query.error && (
      <div className="diff-inline-error">
        <QueryErrorNotice query={query} />
      </div>
    )}
    {query.isPending && (
      <div className="diff-description" aria-hidden="true">
        <Bone width={220} />
      </div>
    )}
    {data && !data.available && (
      <div className="diff-notice">
        <h3>Diff unavailable</h3>
        <p>{data.reason}</p>
      </div>
    )}
    {data?.available && (
      <div className="diff-description">
        <span>
          <GitBranch size={15} /> <code>{data.branch}</code>
        </span>
        <span>{describe(scope, data.baseBranch ?? 'main')}</span>
        <time className="diff-capture" dateTime={data.capturedAt}>
          Captured {displayTime(data.capturedAt)}
        </time>
      </div>
    )}
  </>
);

type DiffEmptyProps = {
  patch: string;
  scope: DiffScope;
  base: string;
};

const DiffEmpty: FC<DiffEmptyProps> = ({ patch, scope, base }) => (
  <div className="diff-notice">
    <h3>{patch ? 'No text preview' : 'No tracked changes'}</h3>
    <p>{patch ? 'This patch contains no previewable text changes.' : noChanges(scope, base)}</p>
  </div>
);

type UntrackedFilesProps = {
  paths: string[];
};

const UntrackedFiles: FC<UntrackedFilesProps> = ({ paths }) => (
  <details className="diff-untracked">
    <summary className="disclosure-summary">
      {paths.length} untracked {paths.length === 1 ? 'file' : 'files'} not included
    </summary>
    <p>Untracked contents are not read. Stage a file in Git to include its diff.</p>
    <ul>
      {paths.map((path) => (
        <li key={path}>
          <code>{path}</code>
        </li>
      ))}
    </ul>
  </details>
);
