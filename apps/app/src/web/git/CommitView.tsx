import { useQueries, useQuery } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GitCommit, GitFileDiff, GitTarget } from '@visor/shared/git/git';
import { errorText } from '@visor/ui/api';
import { CopyButton, IconButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Disclosure, DisclosurePanel } from 'react-aria-components';

import { DiffBrowser } from '~/web/diff/DiffBrowser';
import type { DiffSurface, OutsideTree } from '~/web/diff/DiffBrowser';
import { parsePatch } from '~/web/diff/parse-patch';
import { useReviewDraft } from '~/web/shared/review/draft';

import { askVisor } from './ask-visor';
import { AuthorAvatar } from './AuthorAvatar';
import { commitFileQuery, commitQuery } from './git-api';
import { CommitHeaderBones } from './GitViewBones';
import { Pill } from './Pill';
import './assets/git.css';

const parseDiffs = (diffs: readonly GitFileDiff[]) => {
  const files: ReturnType<typeof parsePatch> = [];
  const unreadable: string[] = [];

  for (const diff of diffs) {
    if (diff.binary) continue;

    try {
      files.push(...parsePatch(diff.patch));
    } catch {
      unreadable.push(diff.path);
    }
  }

  return { files, unreadable };
};

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const CommitDetails: FC<{ commit: GitCommit }> = ({ commit }) => (
  <div className="git-commit-who">
    <span>
      <strong>{commit.author.name}</strong> ·{' '}
      <time dateTime={commit.date}>{WHEN.format(new Date(commit.date))}</time> ·{' '}
      <span className="mono">{commit.author.email}</span>
    </span>
    {commit.body && <p className="git-commit-body">{commit.body}</p>}
    <span className="git-commit-meta">
      {commit.pills.map((pill) => (
        <Pill key={`${pill.kind}:${pill.name}`} pill={pill} />
      ))}
      {commit.parents.map((parent) => (
        <span key={parent} className="mono">
          Parent {shortCommit(parent)}
        </span>
      ))}
    </span>
  </div>
);

type CommitHeaderProps = {
  commit: GitCommit;
  hosted: boolean;
  onAsk: () => void;
};

const CommitHeader: FC<CommitHeaderProps> = ({ commit, hosted, onAsk }) => {
  const narrow = useIsMobile();
  const [open, setOpen] = useState(!hosted && !narrow);
  const added = commit.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const removed = commit.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);

  return (
    <header className="git-commit-header" data-open={open || undefined}>
      <Disclosure isExpanded={open} onExpandedChange={setOpen} style={{ display: 'contents' }}>
        <div className="git-commit-line">
          <h2>
            <Button slot="trigger" className="git-commit-toggle">
              <AuthorAvatar author={commit.author} size={open ? 32 : 22} />
              <span className="git-commit-subject">{commit.subject}</span>
              {!hosted && !open && <span className="mono git-commit-short">{commit.short}</span>}
              {!hosted && (
                <span className="git-lines" aria-label={`${added} lines added, ${removed} removed`}>
                  <span className="git-added">+{added}</span>{' '}
                  <span className="git-removed">−{removed}</span>
                </span>
              )}
              {open ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </Button>
          </h2>
          {!hosted && (
            <>
              <IconButton label="Ask Visor about this commit" onPress={onAsk}>
                <Sparkles size={16} />
              </IconButton>
              <CopyButton label="Copy SHA" value={commit.id} />
            </>
          )}
        </div>
        <DisclosurePanel>{open && <CommitDetails commit={commit} />}</DisclosurePanel>
      </Disclosure>
    </header>
  );
};

type CommitNoticesProps = {
  commitError: unknown;
  patchError: unknown;
  unreadable: readonly string[];
  onRetryCommit: () => void;
  onRetryPatches: () => void;
};

const CommitNotices: FC<CommitNoticesProps> = ({
  commitError,
  patchError,
  unreadable,
  onRetryCommit,
  onRetryPatches,
}) => (
  <>
    {commitError ? <ErrorNotice retry={onRetryCommit}>{errorText(commitError)}</ErrorNotice> : null}
    {patchError ? <ErrorNotice retry={onRetryPatches}>{errorText(patchError)}</ErrorNotice> : null}
    {unreadable.length > 0 && (
      <ErrorNotice>{`Couldn't read the diff for ${unreadable.join(', ')}.`}</ErrorNotice>
    )}
  </>
);

type CommitViewProps = {
  target: GitTarget;
  id: string;
  fullScreen?: boolean;
  surface?: DiffSurface;
  outsideTree?: OutsideTree;
  onAsked?: (key: string) => void;
};

export const CommitView: FC<CommitViewProps> = ({
  target,
  id,
  fullScreen,
  surface,
  outsideTree,
  onAsked,
}) => {
  const commit = useQuery(commitQuery(target, id));
  const ask = askVisor(target, onAsked);
  const narrow = useIsMobile();
  const review = useReviewDraft(`commit:${id}`);

  const patches = useQueries({
    queries: (commit.data?.files ?? []).map((file) => commitFileQuery(target, id, file.path)),
  });

  const patchError = patches.find((patch) => patch.error)?.error;

  const pending =
    commit.isPending || (commit.isSuccess && patches.some((patch) => patch.isPending));

  const ready = commit.isSuccess && !pending && !patchError;

  const { files, unreadable } = ready
    ? parseDiffs(patches.flatMap((patch) => (patch.data ? [patch.data] : [])))
    : { files: [], unreadable: [] };

  const retryPatches = () => {
    for (const patch of patches) if (patch.error) void patch.refetch();
  };

  return (
    <section
      className="git-commit-view"
      aria-label={`Commit ${commit.data?.short ?? shortCommit(id)}`}
    >
      <DiffBrowser
        files={files}
        fullScreen={fullScreen}
        scope="branch"
        review={review}
        ready={ready && (files.length > 0 || !unreadable.length)}
        surface={surface}
        outsideTree={outsideTree}
        lead={
          commit.data && (
            <CommitHeader
              commit={commit.data}
              hosted={Boolean(surface)}
              onAsk={() => void ask({ intent: 'explain', commit: id })}
            />
          )
        }
        notices={
          <CommitNotices
            commitError={commit.error}
            patchError={patchError}
            unreadable={unreadable}
            onRetryCommit={() => void commit.refetch()}
            onRetryPatches={retryPatches}
          />
        }
        pending={pending && !commit.error && !patchError}
        skeleton={
          <DiffSkeleton
            label="Reading the commit"
            tree={!surface && !outsideTree}
            lead={<CommitHeaderBones open={!surface && !narrow} hosted={Boolean(surface)} />}
          />
        }
        empty={<p className="git-note">This commit changes no files.</p>}
      />
    </section>
  );
};
