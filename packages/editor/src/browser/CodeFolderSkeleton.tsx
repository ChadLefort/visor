import { Bone, skeleton } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { TreeSkeleton } from '../code-view/TreeSkeleton';
import { workspace } from '../workspace/store';
import { CodeSidebar } from './CodeSidebar';
import { EditorSkeleton } from './CodeSkeleton';
import { codeGrid } from './file-tree';

import './assets/code.css';
import '../tree/assets/folder-picker.css';

/** The tab bar with the one tab a folder opens on, at the tab bar's height. */
const TabsSkeleton: FC = () => (
  <div className="code-tabs" aria-hidden="true">
    <ul>
      <li data-active>
        <span className="code-tab">
          <Bone width={14} height={14} className="bone-icon" />
          <Bone width="10ch" />
        </span>
      </li>
    </ul>
  </div>
);

/**
 * The folder picker before the folders are known: its box, with a bone for the name, as wide as the
 * name it showed last time.
 */
export const FolderPickerBone: FC = () => {
  const label = useStore(workspace, (state) => state.folderLabel);

  return (
    <div className="code-folder-select" aria-hidden="true">
      <span className="select-trigger code-folder-trigger">
        <span className="code-folder-name">
          {label ? <span className="code-folder-name-bone">{label}</span> : <Bone width="14em" />}
        </span>
        <ChevronDown size={16} />
      </span>
    </div>
  );
};

type CodeContentSkeletonProps = {
  label: string;
  /** The tree is open, so it's beside the file, or on a phone, shown instead of it. */
  tree: boolean;
};

/** A folder on its way: the tree beside the open file, as the code browser lays them out. */
export const CodeContentSkeleton: FC<CodeContentSkeletonProps> = ({ label, tree }) => (
  <div
    ref={codeGrid}
    className={`diff-content code-content${tree ? '' : ' diff-tree-hidden'}`}
    data-tree={tree ? 'open' : 'closed'}
    {...skeleton(label)}
  >
    {tree && (
      <CodeSidebar>
        <TreeSkeleton />
      </CodeSidebar>
    )}
    {tree && <span />}
    <div className="code-file-pane" data-code-file-pane>
      <TabsSkeleton />
      <EditorSkeleton />
    </div>
  </div>
);
