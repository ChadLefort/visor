import { openTab } from '../tabs/code-tabs';
import { noteRecentFile } from '../tabs/file-history';
import type { CodeSplit, PaneName, SplitDirection } from '../workspace/store';
import { changeSplit, closeSplit, codeSplit } from './code-split';

export type CodePanesOptions = {
  folder: string | undefined;
  /** What the address says the first pane shows, and what it shows if it doesn't say. */
  linked: string | undefined;
  first: string | undefined;
  /** Phones have one pane, and the docked terminal. */
  isMobile: boolean;
  terminal: string | undefined;
  /** The docked terminal is open on the same shell, and how to close it. */
  docked: boolean;
  closeDocked: () => void;
  showFirst: (file: string | undefined, line?: number) => void;
  focusEditor: (pane: PaneName) => void;
};

// Each reads the split as it is when the owner acts, and has nothing to do without a folder.
type Acting = CodePanesOptions & { folder: string; split: CodeSplit | undefined };

/** The second pane is the terminal for as long as that's showing, leaving the first with a file. */
export const secondHasFocus = (split: CodeSplit | undefined) =>
  split?.focus === 'second' && !split.terminal;

const showInSecond = (folder: string, split: CodeSplit, file?: string, line?: number) => {
  if (file) {
    openTab(folder, file);
    noteRecentFile(folder, file);
  }

  changeSplit(folder, { ...split, file, line });
};

const showFile = ({ folder, split, showFirst }: Acting, file?: string, line?: number) => {
  if (split && secondHasFocus(split)) {
    showInSecond(folder, split, file, line);

    return;
  }

  // From the terminal, it's the file beside it that's asked for.
  if (split?.focus === 'second') changeSplit(folder, { ...split, focus: 'first' });

  showFirst(file, line);
};

const focusPane = ({ folder, split, first }: Acting, pane: PaneName) => {
  if (!split || split.focus === pane) return;

  changeSplit(folder, { ...split, focus: pane });

  const file = pane === 'first' ? first : split.file;

  if (file && !(pane === 'second' && split.terminal)) openTab(folder, file);
};

const openSplit = ({ folder, split, first, linked, showFirst }: Acting, way: SplitDirection) => {
  if (split) return;

  // The address stays on what the first pane shows, whatever the second one opens.
  if (first && !linked) showFirst(first);

  changeSplit(folder, { direction: way, focus: 'second', file: first });
};

const hideTerminal = ({ folder, split, focusEditor }: Acting) => {
  if (split?.file) changeSplit(folder, { ...split, terminal: undefined, focus: 'first' });
  else closeSplit(folder);

  focusEditor('first');
};

// The terminal stops being the second pane, and otherwise the focused pane goes, leaving the other
// as the only one, which is always the first.
const closePane = (acting: Acting) => {
  const { folder, split, showFirst, focusEditor } = acting;

  if (!split) return;

  if (split.terminal) {
    hideTerminal(acting);

    return;
  }

  if (split.focus === 'first' && split.file) showFirst(split.file);

  closeSplit(folder);
  focusEditor('first');
};

const toggleTerminal = (acting: Acting) => {
  const { folder, split, docked, closeDocked } = acting;

  if (split?.terminal) {
    hideTerminal(acting);

    return;
  }

  if (docked) closeDocked();

  // Below the file by default, as LazyVim's opens.
  changeSplit(folder, { direction: 'below', ...split, terminal: true, focus: 'second' });
};

// A run shows the terminal, and leaves the keys where they were to go again.
const revealTerminal = ({ folder, split, docked }: Acting) => {
  if (docked || split?.terminal) return;

  changeSplit(folder, { direction: 'below', focus: 'first', ...split, terminal: true });
};

export const paneActions = (options: CodePanesOptions) => {
  const { folder, isMobile, focusEditor } = options;

  const act =
    <Args extends unknown[]>(action: (acting: Acting, ...args: Args) => void) =>
    (...args: Args) => {
      if (folder)
        action({ ...options, folder, split: isMobile ? undefined : codeSplit(folder) }, ...args);
    };

  const focus = act(focusPane);

  return {
    showFile: act(showFile),
    focusPane: focus,
    moveTo: (pane: PaneName) => {
      focus(pane);
      focusEditor(pane);
    },
    openSplit: act(openSplit),
    closePane: act(closePane),
    toggleTerminal: act(toggleTerminal),
    revealTerminal: act(revealTerminal),
  };
};

export type PaneActions = ReturnType<typeof paneActions>;
