import { useStore } from 'zustand';

import { type CodeSplit, type PaneName, type SplitDirection, workspace } from '../workspace/store';

export const codeSplit = (folder: string): CodeSplit | undefined =>
  workspace.getState().splits[folder];

/** The split as it's remembered, per project and device. */
export const useCodeSplit = (folder: string | undefined) =>
  useStore(workspace, ({ splits }) => (folder ? splits[folder] : undefined));

export const changeSplit = (folder: string, next: CodeSplit) =>
  workspace.setState(({ splits }) => ({ splits: { ...splits, [folder]: next } }));

export const closeSplit = (folder: string) =>
  workspace.setState(({ splits }) => ({
    splits: Object.fromEntries(Object.entries(splits).filter(([other]) => other !== folder)),
  }));

const ACROSS = { right: ['left', 'right'], below: ['up', 'down'] } as const;

export type PaneMove = 'left' | 'right' | 'up' | 'down';

export const paneToward = (
  direction: SplitDirection,
  from: PaneName,
  move: PaneMove,
): PaneName | undefined => {
  const [back, on] = ACROSS[direction];

  if (from === 'first' && move === on) return 'second';

  return from === 'second' && move === back ? 'first' : undefined;
};

/**
 * What a pane shows once the tabs change around it: the same file if its tab's still there, the same
 * place if the list stayed as long, since then it was renamed, or else the tab beside it, as closing
 * the one showing does.
 */
export const paneFileAfter = (
  before: readonly string[],
  after: readonly string[],
  file: string,
) => {
  if (after.includes(file)) return file;

  const at = before.indexOf(file);

  if (at < 0) return file;

  return after[at] ?? after[at - 1];
};

/** Puts the keys in a pane, or the one that has them. An empty one holds them itself. */
export const focusCodePane = (root: HTMLElement | null, which?: PaneName) => {
  const pane = root?.querySelector<HTMLElement>(
    which ? `[data-pane="${which}"]` : '[data-pane][data-active]',
  );

  const inside = pane?.querySelector<HTMLElement>(
    '.cm-content, [data-code-image-view], [data-terminal-host]',
  );

  (inside ?? pane)?.focus();
};
