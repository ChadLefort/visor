import { openTab } from '../tabs/code-tabs';
import { noteRecentFile } from '../tabs/file-history';
import type { CodeSplit, PaneName, SplitDirection } from '../workspace/store';
import { changeSplit, closeSplit, codeSplit } from './code-split';

export type CodePanesOptions = {
  folder: string | undefined;
  linked: string | undefined;
  first: string | undefined;
  isMobile: boolean;
  terminal: string | undefined;
  docked: boolean;
  closeDocked: () => void;
  showFirst: (file: string | undefined, line?: number) => void;
  focusEditor: (pane: PaneName) => void;
};

type Acting = CodePanesOptions & { folder: string; split: CodeSplit | undefined };

export const secondHasFocus = (split: CodeSplit | undefined) =>
  split?.focus === 'second' && !split.terminal;

const showInSecond = (directory: string, split: CodeSplit, file?: string, line?: number) => {
  if (file) {
    openTab(directory, file);
    noteRecentFile(directory, file);
  }

  changeSplit(directory, { ...split, file, line });
};

const showFile = (
  { folder: directory, split, showFirst }: Acting,
  file?: string,
  line?: number,
) => {
  if (split && secondHasFocus(split)) {
    showInSecond(directory, split, file, line);

    return;
  }

  if (split?.focus === 'second') changeSplit(directory, { ...split, focus: 'first' });

  showFirst(file, line);
};

const focusPane = ({ folder: directory, split, first }: Acting, pane: PaneName) => {
  if (!split || split.focus === pane) return;

  changeSplit(directory, { ...split, focus: pane });

  const file = pane === 'first' ? first : split.file;

  if (file && !(pane === 'second' && split.terminal)) openTab(directory, file);
};

const openSplit = (
  { folder: directory, split, first, linked, showFirst }: Acting,
  way: SplitDirection,
) => {
  if (split) return;

  if (first && !linked) showFirst(first);

  changeSplit(directory, { direction: way, focus: 'second', file: first });
};

const hideTerminal = ({ folder: directory, split, focusEditor }: Acting) => {
  if (split?.file) changeSplit(directory, { ...split, terminal: undefined, focus: 'first' });
  else closeSplit(directory);

  focusEditor('first');
};

const closePane = (acting: Acting) => {
  const { folder: directory, split, showFirst, focusEditor } = acting;

  if (!split) return;

  if (split.terminal) {
    hideTerminal(acting);

    return;
  }

  if (split.focus === 'first' && split.file) showFirst(split.file);

  closeSplit(directory);
  focusEditor('first');
};

const toggleTerminal = (acting: Acting) => {
  const { folder: directory, split, docked, closeDocked } = acting;

  if (split?.terminal) {
    hideTerminal(acting);

    return;
  }

  if (docked) closeDocked();

  changeSplit(directory, { direction: 'below', ...split, terminal: true, focus: 'second' });
};

const revealTerminal = ({ folder: directory, split, docked }: Acting) => {
  if (docked || split?.terminal) return;

  changeSplit(directory, { direction: 'below', focus: 'first', ...split, terminal: true });
};

export const paneActions = (options: CodePanesOptions) => {
  const { folder: directory, isMobile, focusEditor } = options;

  const act =
    <Args extends unknown[]>(action: (acting: Acting, ...args: Args) => void) =>
    (...args: Args) => {
      if (directory) {
        action(
          { ...options, folder: directory, split: isMobile ? undefined : codeSplit(directory) },
          ...args,
        );
      }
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
