import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { TreeSkeleton } from '../code-view/TreeSkeleton';
import { useEditorHost } from '../host';
import { workspace } from '../workspace/store';
import { CodeSidebar } from './CodeSidebar';
import { EditorSkeleton } from './CodeSkeleton';
import { codeGrid } from './file-tree';

import './assets/code.css';
import '../tree/assets/directory-picker.css';

const TabsSkeleton: FC = () => (
  <div className="code-tab-bar" aria-hidden="true">
    <div className="code-tabs">
      <ul>
        <li data-active>
          <span className="code-tab">
            <Bone width={14} height={14} className="bone-icon" />
            <Bone width="10ch" />
          </span>
        </li>
      </ul>
    </div>
  </div>
);

export const DirectoryPickerBone: FC = () => {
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
  tree: boolean;
};

export const CodeContentSkeleton: FC<CodeContentSkeletonProps> = ({ label, tree }) => {
  const hostTabs = useEditorHost().surface?.tabs;

  return (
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
        {!hostTabs && <TabsSkeleton />}
        <EditorSkeleton />
      </div>
    </div>
  );
};
