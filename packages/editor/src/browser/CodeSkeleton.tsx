import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { workspace } from '../workspace/store';
import { CodeSidebar } from './CodeSidebar';
import { codeGrid } from './file-tree';

import './assets/code.css';
import '../tree/assets/folder-picker.css';
import '../symbols/assets/symbols.css';

// The tree's and the editor's rows, in pixels, as Pierre's tree and CodeMirror draw them.
const TREE_ROW = 30;
const CODE_LINE = 23;

// As many rows as the window is tall, so a skeleton fills its pane whatever the pane's height.
const rowsToFill = (height: number) => Math.ceil((globalThis.innerHeight || 900) / height);

// A project's tree, a few levels deep: each row's depth, whether it's a folder, and its name's width.
const TREE: readonly (readonly [number, boolean, number])[] = [
  [0, true, 7],
  [0, true, 3],
  [1, true, 7],
  [1, true, 5],
  [2, false, 11],
  [2, false, 8],
  [1, false, 9],
  [1, false, 14],
  [1, false, 10],
  [1, false, 7],
  [1, true, 6],
  [2, true, 4],
  [3, false, 12],
  [3, false, 9],
  [2, false, 13],
  [1, false, 8],
  [0, true, 6],
  [1, false, 9],
  [1, false, 12],
  [0, false, 9],
  [0, false, 14],
  [0, false, 12],
  [0, false, 10],
  [0, false, 9],
];

/** The project's tree on its way: folders and their files at the tree's row height and indent. */
const ProjectTreeSkeleton: FC = () => (
  <div className="code-tree-skeleton">
    {range(rowsToFill(TREE_ROW)).map((row) => {
      const [depth, folder, name] = TREE[row % TREE.length] ?? [0, false, 8];

      return (
        <div
          key={row}
          className="code-tree-skeleton-row"
          style={{ ...wave(row), paddingLeft: `${8 + depth * 22}px` }}
        >
          {folder && (
            <span className="code-tree-skeleton-chevron">
              <Bone width={8} height={8} />
            </span>
          )}
          <Bone width={16} height={16} className="bone-icon" />
          <Bone width={`${name}ch`} />
        </div>
      );
    })}
  </div>
);

// Code by indent and length in characters, 0 for a blank line: imports, a type, and functions
// with nested blocks, so the page reads as a source file.
const CODE: readonly (readonly [number, number])[] = [
  [0, 38],
  [0, 44],
  [0, 31],
  [0, 0],
  [0, 26],
  [1, 18],
  [1, 24],
  [1, 15],
  [0, 2],
  [0, 0],
  [0, 52],
  [1, 34],
  [1, 0],
  [1, 22],
  [2, 41],
  [2, 29],
  [1, 1],
  [1, 0],
  [1, 46],
  [2, 33],
  [3, 27],
  [2, 2],
  [1, 18],
  [0, 2],
  [0, 0],
  [0, 40],
  [1, 57],
  [1, 30],
  [0, 2],
  [0, 0],
];

const CodeLines: FC = () => (
  <div className="code-editor-skeleton-lines">
    {range(rowsToFill(CODE_LINE)).map((line) => {
      const [indent, length] = CODE[line % CODE.length] ?? [0, 0];

      return (
        <div key={line} className="code-editor-skeleton-line" style={wave(line)}>
          <span className="code-editor-skeleton-number">{line + 1}</span>
          <span style={{ paddingLeft: `${indent * 2}ch` }}>
            {length > 0 && <Bone width={`${length}ch`} />}
          </span>
        </div>
      );
    })}
  </div>
);

/**
 * An open file on its way: its breadcrumb, the gutter and lines filling the editor, its status line.
 * Without a label it's part of a larger skeleton that names what's loading.
 */
export const CodeFileSkeleton: FC<{ label?: string }> = ({ label }) => (
  <div className="file-editor code-editor-skeleton" {...(label ? skeleton(label) : {})}>
    <div className="symbol-breadcrumbs">
      <Bone width="3ch" />
      <Bone width="10ch" />
    </div>
    <div className="file-editor-body">
      <CodeLines />
    </div>
    <div className="code-status">
      <Bone width="14ch" />
      <Bone width="24ch" className="code-editor-skeleton-facts" />
    </div>
  </div>
);

/** The tab bar with the one tab a folder opens on. */
const TabsSkeleton: FC = () => (
  <nav className="code-tabs">
    <ul>
      <li data-active>
        <span className="code-tab">
          <Bone width={14} height={14} className="bone-icon" />
          <Bone width="10ch" />
        </span>
      </li>
    </ul>
  </nav>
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
        <ProjectTreeSkeleton />
      </CodeSidebar>
    )}
    {tree && <span />}
    <div className="code-file-pane" data-code-file-pane>
      <TabsSkeleton />
      <CodeFileSkeleton />
    </div>
  </div>
);
