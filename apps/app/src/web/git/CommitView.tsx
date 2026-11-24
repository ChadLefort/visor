import { useQueries, useQuery } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import type { GitCommit, GitFileDiff, GitTarget } from '@visor/shared/git';
import { errorText } from '@visor/ui/api';
import { Button, CopyButton, IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { type FC, useState } from 'react';

import { DiffBrowser, type DiffSurface, type OutsideTree } from '@/web/diff/DiffBrowser';
import { parsePatch } from '@/web/diff/parse-patch';
import { PhotoAvatar } from '@/web/shared/PhotoAvatar';
import { useReviewDraft } from '@/web/shared/review/draft';

import { askVisor } from './ask-visor';
import { commitFileQuery, commitQuery } from './git-api';
import { CommitHeaderBones } from './GitViewBones';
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

// The author, when, the message past its subject, and where the commit sits.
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
          Parent {parent.slice(0, 7)}
        </span>
      ))}
    </span>
  </div>
);

type CommitHeaderProps = {
  commit: GitCommit;
  /** Hosted by an app whose own bar already shows the commit's id and line counts. */
  hosted: boolean;
  onAsk: () => void;
};

/**
 * Who and why, as one line that opens to the whole message. It starts open only with room to spare,
 * and scrolls away with the files either way.
 */
const CommitHeader: FC<CommitHeaderProps> = ({ commit, hosted, onAsk }) => {
  const narrow = useIsMobile();
  const [open, setOpen] = useState(!hosted && !narrow);
  const added = commit.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const removed = commit.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);

  return (
    <header className="git-commit-header" data-open={open || undefined}>
      <div className="git-commit-line">
        <h2>
          <Button className="git-commit-toggle" aria-expanded={open} onPress={() => setOpen(!open)}>
            <PhotoAvatar name={commit.author.name} size={open ? 32 : 22} />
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
      {open && <CommitDetails commit={commit} />}
    </header>
  );
};

type CommitViewProps = {
  target: GitTarget;
  id: string;
  fullScreen?: boolean;
  /** The file to go to once it's loaded. */
  file?: string;
  /** An app hosting the page, which lists the files and shows the commit's id itself. */
  surface?: DiffSurface;
  /** Code's sidebar, which lists the commit's files in place of a tree of its own. */
  outsideTree?: OutsideTree;
  /** Opens the chat a Code folder's Ask Visor started; a chat's own answers in place. */
  onAsked?: (key: string) => void;
};

/** A commit: who and why, then each file it changed, drawn as the diff window draws a diff. */
export const CommitView: FC<CommitViewProps> = ({
  target,
  id,
  fullScreen,
  file,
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
          <>
            {!ready && !commit.error && (
              <DiffSkeleton
                label="Reading the commit"
                tree={!surface && !outsideTree}
                lead={<CommitHeaderBones open={!surface && !narrow} hosted={Boolean(surface)} />}
              />
            )}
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
