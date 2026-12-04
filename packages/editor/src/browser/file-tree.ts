import { heldElement, slideStartColumn } from '@visor/ui/controls/disclosure-motion';
import { createStore, useStore } from 'zustand';

export const FILE_TREE_ID = 'code-file-tree';
export const FILE_TREE_COMMAND_ID = 'file-tree';

// Unset until toggled, when the view picks: phones open a linked file rather than the tree.
const fileTree = createStore<{ open?: boolean }>()(() => ({}));

export const useFileTreeOpen = () => useStore(fileTree, (state) => state.open);

export const setFileTreeOpen = (open: boolean) => fileTree.setState({ open });

const { hold, held: grid } = heldElement();

export const codeGrid = hold;

export const toggleFileTree = (open: boolean) =>
  slideStartColumn(grid(), open, () => setFileTreeOpen(!open));
