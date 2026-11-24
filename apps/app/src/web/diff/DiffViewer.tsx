import type { FileDiffMetadata } from '@pierre/diffs';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { DIFF_SCOPES, isNamedScope } from '@visor/shared/diff-scopes';
import { type DiffScope, type NamedDiffScope } from '@visor/shared/types';
import { Button, Segment } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { Bone } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { GitBranch, RefreshCw } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { RadioGroup } from 'react-aria-components';

import { sendToConversation } from '@/web/code/ask-agent';
import { useSnapshot } from '@/web/data/snapshots';
import { QueryErrorNotice } from '@/web/shared/QueryErrorNotice';
import { useReviewDraft } from '@/web/shared/review/draft';

import { useDiffComments } from './comment-diff-threads';
import { DiffBrowser } from './DiffBrowser';
import type { PhoneDiff } from './phone-diff';
import { ReviewFooter } from './ReviewFooter';
import { DEFAULT_SCOPE, SCOPE_LABELS, scopeLabels } from './scopes';
import { usePhoneReview, useSendReview } from './send-review';
import { useDiffThreads } from './useDiffThreads';
import { useWorkspaceDiff } from './useWorkspaceDiff';

type DiffViewerProps = {
  ticketKey: string;
  file?: string;
  fullScreen?: boolean;
  /** The iPhone app hosting the diff, which shows its comments, files and controls itself. */
  phone?: PhoneDiff;
  /** The comparison, when the Git window's panel picks it too. */
  scope?: DiffScope;
  onScope?: (scope: DiffScope) => void;
  /** What picks the comparison in place of the segments, like the Git window's dropdown. */
  scopePicker?: ReactNode;
};

type WorkspaceDiff = ReturnType<typeof useWorkspaceDiff>;

type Snapshot = NonNullable<WorkspaceDiff['data']>['snapshot'];

export const DiffViewer: FC<DiffViewerProps> = ({
  ticketKey,
  file,
  fullScreen,
  phone,
  scopePicker,
  ...picked
}) => {
  const [own, setOwn] = useState(DEFAULT_SCOPE);
  const scope = picked.scope ?? own;
  const setScope = picked.onScope ?? setOwn;
  const query = useWorkspaceDiff(ticketKey, scope);
  const data = query.data?.snapshot;
  const review = useReviewDraft(ticketKey);
  const snapshot = useSnapshot(ticketKey);
  const folder = snapshot.data?.ticket.workspace ?? snapshot.data?.ticket.repository;
  const summary = snapshot.data?.ticket.summary ?? ticketKey;
  const client = useQueryClient();
  const files = query.data?.files ?? NO_FILES;
  const comments = useDiffComments(folder, files, scope);

  const threads = useDiffThreads(phone, {
    folder,
    scope,
    files,
    unavailable: data?.available === false ? data.reason : undefined,
    comments,
    setScope,
    refetch: query.refetch,
  });

  const sendReview = useSendReview({ ticketKey, folder, summary });

  usePhoneReview(phone, review.draft.comments.length, () => {
    if (review.draft.comments.length && !sendReview.isPending) sendReview.mutate(review.draft);
  });

  // The same as from a file: this comment and whatever else is waiting, to this ticket.
  const sendNow = useMutation({
    mutationFn: () => sendToConversation(client, folder, { key: ticketKey, summary }, ''),
    // The comments wait for the next message. No Try again: what went would go twice.
    onError: (error) => toast.error("Couldn't send the comments now", { error }),
  });

  return (
    <>
      <DiffBrowser
        files={files}
        firstFile={file}
        fullScreen={fullScreen}
        folder={folder}
        scope={scope}
        review={review}
        threads={threads}
        surface={phone?.surface}
        sendNow={{
          target: (
            <>
              <span>Send to</span>
              <strong title={summary}>{summary}</strong>
            </>
          ),
          saveLabel: 'Add to next message',
          send: (comment) => {
            review.save(comment);
            sendNow.mutate();
          },
        }}
        ready={data?.available === true}
        toolbar={
          <DiffScopeControls scope={scope} onScope={setScope} query={query} picker={scopePicker} />
        }
        notices={<DiffNotices query={query} data={data} scope={scope} />}
        empty={
          data?.available && (
            <DiffEmpty patch={data.patch} scope={scope} base={data.baseBranch ?? 'main'} />
          )
        }
      />
      {data?.available && data.untracked.length > 0 && <UntrackedFiles paths={data.untracked} />}
      {!phone && (
        <ReviewFooter ticketKey={ticketKey} review={review} folder={folder} summary={summary} />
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
  scope: DiffScope;
  onScope: (scope: DiffScope) => void;
  query: WorkspaceDiff;
  picker?: ReactNode;
};

// The named comparisons side by side, unless a picker that also takes a commit stands in for them.
const DiffScopeControls: FC<DiffScopeControlsProps> = ({ scope, onScope, query, picker }) => (
  <>
    {picker ?? (
      <RadioGroup
        className="diff-tabs"
        aria-label="Compare changes"
        value={scope}
        onChange={(value) =>
          onScope(DIFF_SCOPES.find((option) => option === value) ?? DEFAULT_SCOPE)
        }
      >
        {DIFF_SCOPES.map((value) => (
          <Segment
            key={value}
            className="diff-scope-option"
            value={value}
            aria-label={SCOPE_LABELS[value].full}
          >
            <span className="diff-label">{SCOPE_LABELS[value].full}</span>
            <span className="diff-label-short">{SCOPE_LABELS[value].short}</span>
          </Segment>
        ))}
      </RadioGroup>
    )}
    <Button
      className="button button-quiet diff-refresh"
      onPress={() => {
        void query.refetch();
      }}
      isDisabled={query.isFetching}
      aria-label="Refresh diff"
    >
      <RefreshCw size={17} className={query.isFetching ? 'spin' : undefined} />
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
      <>
        {/* The line naming the branch and what it's compared with, as tall as it will be. */}
        <div className="diff-description" aria-hidden="true">
          <Bone width={220} />
        </div>
        <DiffSkeleton label="Reading workspace changes" />
      </>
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
