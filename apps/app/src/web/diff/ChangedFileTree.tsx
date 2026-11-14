import type { FileDiffMetadata } from '@pierre/diffs';
import type { GitStatus } from '@pierre/trees';
import { FileTree, useFileTree } from '@pierre/trees/react';
import { TREE_CSS } from '@visor/editor/tree/tree-css';
import { type FC, useEffect, useRef } from 'react';

const STATUS: Record<FileDiffMetadata['type'], GitStatus> = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
};

type ChangedFileTreeProps = {
  files: FileDiffMetadata[];
  selected: string;
  commentCounts: Map<string, number>;
  onSelect: (name: string) => void;
};

// The tree keeps its own model, so the parent remounts it (by key) when the files change. Comment
// counts only redraw its rows, so folders stay as the owner left them.
export const ChangedFileTree: FC<ChangedFileTreeProps> = ({
  files,
  selected,
  commentCounts,
  onSelect,
}) => {
  const names = new Set(files.map((file) => file.name));
  const counts = useRef(commentCounts);

  const { model } = useFileTree({
    paths: files.map((file) => file.name),
    gitStatus: files.map((file) => ({ path: file.name, status: STATUS[file.type] })),
    initialExpansion: 'open',
    initialSelectedPaths: [selected],
    flattenEmptyDirectories: true,
    unsafeCSS: TREE_CSS,
    onSelectionChange: (paths) => {
      const path = paths.at(-1);

      if (path && names.has(path)) onSelect(path);
    },
    renderRowDecoration: ({ item }) => {
      const count = counts.current.get(item.path);

      return count
        ? { text: `${count}`, title: `${count} draft ${count === 1 ? 'comment' : 'comments'}` }
        : null;
    },
  });

  useEffect(() => {
    if (counts.current === commentCounts) return;

    counts.current = commentCounts;
    // The tree has no redraw of its own; setting what it already has draws its rows again.
    model.setComposition(model.getComposition());
  }, [model, commentCounts]);

  // Keyboard jumps change the file from outside the tree, so its highlight follows.
  useEffect(() => {
    if (model.getSelectedPaths().includes(selected)) return;

    for (const path of model.getSelectedPaths()) model.getItem(path)?.deselect();

    model.getItem(selected)?.select();
    model.scrollToPath(selected, { offset: 'center' });
  }, [model, selected]);

  return <FileTree className="diff-file-tree" model={model} aria-label="Changed files" />;
};
