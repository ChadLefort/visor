import { useQueries, useQuery } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import type { GitCommit, GitFileDiff, GitTarget } from '@visor/shared/git';
import { errorText } from '@visor/ui/api';
import { CopyButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';

import { DiffBrowser } from '@/web/diff/DiffBrowser';
import { parsePatch } from '@/web/diff/parse-patch';
import { PhotoAvatar } from '@/web/shared/PhotoAvatar';
import { useReviewDraft } from '@/web/shared/review/draft';

import { commitFileQuery, commitQuery } from './git-api';
import { Pill } from './Pill';
import './assets/git.css';

// A binary file has no lines to draw, and a patch the parser can't read leaves the rest showing.
const drawable = (diff: GitFileDiff) => {
  if (diff.binary) return [];

  try {
    return parsePatch(diff.patch);
  } catch {
    return [];
  }
};

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type CommitHeaderProps = { commit: GitCommit };

const CommitHeader: FC<CommitHeaderProps> = ({ commit }) => {
  const added = commit.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const removed = commit.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);

  return (
    <header className="git-commit-header">
      <PhotoAvatar name={commit.author.name} size={36} />
      <div className="git-commit-who">
        <strong>{commit.author.name}</strong>
        <span>
          <time dateTime={commit.date}>{WHEN.format(new Date(commit.date))}</time> ·{' '}
          <span className="mono">{commit.author.email}</span>
        </span>
        <h2>{commit.subject}</h2>
        {commit.body && <p className="git-commit-body">{commit.body}</p>}
        <span className="git-commit-meta">
          {commit.pills.map((pill) => (
            <Pill key={`${pill.kind}:${pill.name}`} pill={pill} />
          ))}
          {commit.parents.map((parent) => (
            <span key={parent} className="mono">
              Parent {parent.slice(0, 7)}
            </span>
          ))}
          <span className="git-lines" aria-label={`${added} lines added, ${removed} removed`}>
            <span className="git-added">+{added}</span>{' '}
            <span className="git-removed">−{removed}</span>
          </span>
        </span>
      </div>
      <CopyButton label="Copy SHA" value={commit.id} />
    </header>
  );
};

type CommitViewProps = {
  target: GitTarget;
  id: string;
  fullScreen?: boolean;
  /** The file to go to once it's loaded. */
  file?: string;
};

/** A commit: who and why, then each file it changed, drawn as the diff window draws a diff. */
export const CommitView: FC<CommitViewProps> = ({ target, id, fullScreen, file }) => {
  const commit = useQuery(commitQuery(target, id));
  const review = useReviewDraft(`commit:${id}`);

  const patches = useQueries({
    queries: (commit.data?.files ?? []).map((file) => commitFileQuery(target, id, file.path)),
  });

  const ready = commit.isSuccess && patches.every((patch) => patch.isSuccess);

  const files = ready ? patches.flatMap((patch) => (patch.data ? drawable(patch.data) : [])) : [];

  return (
    <section className="git-commit-view" aria-label={`Commit ${id.slice(0, 7)}`}>
      <DiffBrowser
        files={files}
        firstFile={file}
        fullScreen={fullScreen}
        scope="branch"
        review={review}
        ready={ready}
        notices={
          <>
            {commit.data && <CommitHeader commit={commit.data} />}
            {!ready && !commit.error && <DiffSkeleton label="Reading the commit" />}
            {commit.error && (
              <ErrorNotice retry={() => void commit.refetch()}>
                {errorText(commit.error)}
              </ErrorNotice>
            )}
          </>
        }
        empty={<p className="git-note">This commit changes no files.</p>}
      />
    </section>
  );
};
