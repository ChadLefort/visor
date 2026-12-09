import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { CodeTreeContext } from '@visor/editor/browser/code-tree';
import type { EditorGit } from '@visor/editor/host';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GitFileChange } from '@visor/shared/git/git';
import { IconButton } from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { ArrowLeft } from 'lucide-react';
import { use } from 'react';
import type { FC } from 'react';
import { createStore, useStore } from 'zustand';

import type { OutsideTree } from '~/web/diff/DiffBrowser';

import { ChangeTree } from './ChangeTree';
import { commitQuery, statusQuery } from './git-api';
import { gitViewPath, parseGitView } from './git-views';
import { TreeBones } from './GitSkeletons';
import { GitView } from './GitView';

const picks = createStore<{ picked: Record<string, string> }>(() => ({ picked: {} }));

const pickKey = (directory: string, path: string) => `${directory}\0${path}`;

const pick = (directory: string, path: string, name: string) => {
  const key = pickKey(directory, path);

  picks.setState(({ picked }) => {
    if (picked[key] !== name) return { picked: { ...picked, [key]: name } };

    const { [key]: _removed, ...rest } = picked;

    return { picked: rest };
  });
};

type HeaderProps = { title: string; count?: number; onBack: () => void };

const FilesHeader: FC<HeaderProps> = ({ title, count, onBack }) => (
  <div className="git-files-header">
    <IconButton label="Back to the project's files" onPress={onBack}>
      <ArrowLeft size={16} />
    </IconButton>
    <span className="git-files-title">
      {title} ·{' '}
      {count === undefined ? (
        <Bone width="6ch" className="git-files-count-bone" />
      ) : count === 1 ? (
        '1 file'
      ) : (
        `${count} files`
      )}
    </span>
  </div>
);

const CommitFiles: FC<{ folder: string; path: string; id: string; onBack: () => void }> = ({
  folder: directory,
  path,
  id,
  onBack,
}) => {
  const commit = useQuery(commitQuery({ folder: directory }, id));
  const files: GitFileChange[] = commit.data?.files ?? [];
  const title = `Commit ${commit.data?.short ?? shortCommit(id)}`;

  return (
    <>
      <FilesHeader title={title} count={commit.data?.files.length} onBack={onBack} />
      {commit.isPending ? (
        <TreeBones rows={3} label="Reading the commit" />
      ) : (
        <ChangeTree
          key={files.map((file) => file.path).join('\n')}
          status={{ staged: [], unstaged: files }}
          compared
          onOpen={(name) => pick(directory, path, name)}
        />
      )}
    </>
  );
};

const ChangeFiles: FC<{ folder: string; onOpen: (path: string) => void; onBack: () => void }> = ({
  folder: directory,
  onOpen,
  onBack,
}) => {
  const status = useQuery(statusQuery({ folder: directory }));
  const changes = status.data ?? { staged: [], unstaged: [] };

  return (
    <>
      <FilesHeader
        title="Changes"
        count={status.data && changes.staged.length + changes.unstaged.length}
        onBack={onBack}
      />
      {status.isPending ? (
        <TreeBones rows={3} />
      ) : (
        <ChangeTree
          key={[
            ...changes.staged.map((file) => file.path),
            '|',
            ...changes.unstaged.map((file) => file.path),
          ].join('\n')}
          status={changes}
          onOpen={(name, side) => onOpen(gitViewPath({ kind: 'change', side, path: name }))}
        />
      )}
    </>
  );
};

export const CodeGitFiles: EditorGit['Files'] = ({ directory, path, onOpen, onBack }) => {
  const view = parseGitView(path);

  if (view?.kind === 'commit') {
    return <CommitFiles folder={directory} path={path} id={view.id} onBack={onBack} />;
  }

  return <ChangeFiles folder={directory} onOpen={onOpen} onBack={onBack} />;
};

export const CodeGitView: EditorGit['View'] = ({ directory, path, onOpen }) => {
  const sidebar = use(CodeTreeContext);
  const picked = useStore(picks, (state) => state.picked[pickKey(directory, path)]);
  const navigate = useNavigate();

  const outsideTree: OutsideTree | undefined = sidebar
    ? { ...sidebar, picked, onPick: (name) => pick(directory, path, name) }
    : undefined;

  return (
    <GitView
      target={{ folder: directory }}
      path={path}
      onOpen={onOpen}
      outsideTree={outsideTree}
      onAsked={(key) => void navigate({ to: '/chat/$key', params: { key } })}
    />
  );
};
