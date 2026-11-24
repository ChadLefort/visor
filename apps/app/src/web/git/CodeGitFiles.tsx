import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { CodeTreeContext } from '@visor/editor/browser/code-tree';
import type { EditorGit } from '@visor/editor/host';
import type { GitFileChange } from '@visor/shared/git';
import { IconButton } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { ArrowLeft } from 'lucide-react';
import { type FC, use } from 'react';
import { createStore, useStore } from 'zustand';

import type { OutsideTree } from '@/web/diff/DiffBrowser';

import { ChangeTree } from './ChangeTree';
import { commitQuery, statusQuery } from './git-api';
import { gitViewPath, parseGitView } from './git-views';
import { TreeBones } from './GitSkeletons';
import { GitView } from './GitView';

// The file picked in a commit's tab, by the tab, which its diff and Code's sidebar both follow.
const picks = createStore<{ picked: Record<string, string> }>(() => ({ picked: {} }));

const pick = (path: string, name: string) =>
  picks.setState(({ picked }) =>
    picked[path] === name ? {} : { picked: { ...picked, [path]: name } },
  );

/** `count` is left out until the files are read, which a bone stands in for. */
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
  folder,
  path,
  id,
  onBack,
}) => {
  const commit = useQuery(commitQuery({ folder }, id));
  const files: GitFileChange[] = commit.data?.files ?? [];
  const title = `Commit ${id.slice(0, 7)}`;

  return (
    <>
      <FilesHeader title={title} count={commit.data?.files.length} onBack={onBack} />
      {commit.isPending ? (
        <TreeBones rows={3} label="Reading the commit" />
      ) : (
        <ChangeTree
          key={files.map((file) => file.path).join('\n')}
          status={{ staged: [], unstaged: files }}
          compared={title}
          onOpen={(name) => pick(path, name)}
        />
      )}
    </>
  );
};

const ChangeFiles: FC<{ folder: string; onOpen: (path: string) => void; onBack: () => void }> = ({
  folder,
  onOpen,
  onBack,
}) => {
  const status = useQuery(statusQuery({ folder }));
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
          key={[...changes.staged, '|', ...changes.unstaged].map(String).join('\n')}
          status={changes}
          onOpen={(name, side) => onOpen(gitViewPath({ kind: 'change', side, path: name }))}
        />
      )}
    </>
  );
};

/** A commit's or a change's files, in Code's sidebar while its tab shows. */
export const CodeGitFiles: EditorGit['Files'] = ({ folder, path, onOpen, onBack }) => {
  const view = parseGitView(path);

  if (view?.kind === 'commit')
    return <CommitFiles folder={folder} path={path} id={view.id} onBack={onBack} />;

  return <ChangeFiles folder={folder} onOpen={onOpen} onBack={onBack} />;
};

/** A Git view in a Code tab, whose files Code's sidebar lists, and whose Files shows that sidebar. */
export const CodeGitView: EditorGit['View'] = ({ folder, path, onOpen }) => {
  const sidebar = use(CodeTreeContext);
  const picked = useStore(picks, (state) => state.picked[path]);
  const navigate = useNavigate();

  const outsideTree: OutsideTree | undefined = sidebar
    ? { ...sidebar, picked, onPick: (name) => pick(path, name) }
    : undefined;

  return (
    <GitView
      target={{ folder }}
      path={path}
      onOpen={onOpen}
      outsideTree={outsideTree}
      onAsked={(key) => void navigate({ to: '/chat/$key', params: { key } })}
    />
  );
};
