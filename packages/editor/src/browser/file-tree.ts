import { createStore, useStore } from 'zustand';

/** The Code view's file tree, which the app's rail toggles where other views collapse the sidebar. */
export const FILE_TREE_ID = 'code-file-tree';

// Unset until toggled, when the view picks: phones open a linked file rather than the tree.
const fileTree = createStore<{ open?: boolean }>()(() => ({}));

export const useFileTreeOpen = () => useStore(fileTree, (state) => state.open);

export const setFileTreeOpen = (open: boolean) => fileTree.setState({ open });
