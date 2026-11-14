import { type Command, useCommands } from '@visor/ui/commands/registry';
import { Columns2, ListChecks, Rows2, SquareTerminal, SwitchCamera, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef } from 'react';

import { connectCodeTerminal } from '../run/terminal-typing';
import { useRunTask } from '../run/useRunTask';
import {
  CLOSE_PANE,
  CODE_TERMINAL_PANE,
  OTHER_PANE,
  RUN_TASK,
  SPLIT_BELOW,
  SPLIT_RIGHT,
} from '../tab-commands';
import { useFolderTabs } from '../tabs/code-tabs';
import type { CodeSplit } from '../workspace/store';
import { changeSplit, paneFileAfter, useCodeSplit } from './code-split';
import {
  type CodePanesOptions,
  type PaneActions,
  paneActions,
  secondHasFocus,
} from './pane-actions';

const otherFile = (split: CodeSplit | undefined, first: string | undefined) => {
  if (!split || split.terminal) return undefined;

  return split.focus === 'second' ? first : split.file;
};

// Closing, losing or renaming a tab moves any pane showing it, as Snacks' bufdelete does. Closing
// the one in the focused pane already says where to go next.
const followTabs = (
  { folder, first, showFirst }: CodePanesOptions & { folder: string },
  split: CodeSplit,
  before: readonly string[],
  paths: readonly string[],
) => {
  const second = split.file && paneFileAfter(before, paths, split.file);

  if (second !== split.file) changeSplit(folder, { ...split, file: second });

  if (!first || split.focus !== 'second') return;

  const file = paneFileAfter(before, paths, first);

  if (file !== first) showFirst(file);
};

const useFollowTabs = (options: CodePanesOptions, split: CodeSplit | undefined) => {
  const { folder } = options;
  const { paths } = useFolderTabs(folder);
  const seen = useRef({ folder, paths });

  const follow = useEffectEvent(() => {
    const before = seen.current;

    seen.current = { folder, paths };

    if (folder && split && before.folder === folder && before.paths !== paths)
      followTabs({ ...options, folder }, split, before.paths, paths);
  });

  useEffect(() => follow(), [folder, paths]);
};

const paneCommands = (
  { openSplit, closePane, moveTo }: PaneActions,
  split: CodeSplit | undefined,
): Command[] =>
  split
    ? [
        {
          id: CLOSE_PANE,
          leader: 'leader.close-pane' as const,
          label: 'Close this pane',
          icon: X,
          run: closePane,
        },
        {
          id: OTHER_PANE,
          leader: 'leader.other-pane' as const,
          label: 'Other pane',
          icon: SwitchCamera,
          run: () => moveTo(split.focus === 'first' ? 'second' : 'first'),
        },
      ]
    : [
        {
          id: SPLIT_RIGHT,
          leader: 'leader.split-right' as const,
          label: 'Split to the right',
          icon: Columns2,
          run: () => openSplit('right'),
        },
        {
          id: SPLIT_BELOW,
          leader: 'leader.split-below' as const,
          label: 'Split below',
          icon: Rows2,
          run: () => openSplit('below'),
        },
      ];

const terminalCommands = (
  toggle: () => void,
  runTask: () => void,
  split: CodeSplit | undefined,
): Command[] => [
  {
    id: CODE_TERMINAL_PANE,
    leader: 'leader.code-terminal' as const,
    label: split?.terminal ? 'Hide terminal' : 'Terminal beside the file',
    icon: SquareTerminal,
    keys: 'app.code-terminal',
    run: toggle,
  },
  {
    id: RUN_TASK,
    leader: 'leader.run-task' as const,
    label: 'Run a task',
    icon: ListChecks,
    run: runTask,
  },
  // The shell has one place at a time, so the app's terminal key hides this one.
  ...(split?.terminal
    ? [
        {
          id: 'terminal-in-split',
          label: 'Hide terminal',
          icon: SquareTerminal,
          keys: 'app.terminal' as const,
          replaces: 'terminal',
          run: toggle,
        },
      ]
    : []),
];

const useTerminalPort = (options: CodePanesOptions, actions: PaneActions) => {
  const { terminal, docked } = options;
  const reveal = useEffectEvent(() => actions.revealTerminal());
  const open = useEffectEvent(() => docked);

  useEffect(() => {
    if (!terminal) return;

    return connectCodeTerminal({ id: terminal, open: () => open(), reveal: () => reveal() });
  }, [terminal]);
};

/**
 * The Code view's two panes. The first's file is the address's and the second's is kept with the
 * split. Tabs are one list for the project, as LazyVim's bufferline is, and belong to the focused pane.
 */
export const useCodePanes = (options: CodePanesOptions) => {
  const { folder, first, terminal, isMobile } = options;
  const stored = useCodeSplit(folder);
  const split = isMobile ? undefined : stored;
  const actions = paneActions(options);
  const runTask = useRunTask(folder, first);
  const offered = !isMobile && folder;

  useFollowTabs(options, split);
  useTerminalPort(options, actions);

  useCommands([
    ...(offered ? paneCommands(actions, split) : []),
    ...(offered && terminal
      ? terminalCommands(actions.toggleTerminal, () => void runTask(), split)
      : []),
  ]);

  return {
    split,
    secondFile: split?.file,
    focusedFile: secondHasFocus(split) ? split?.file : first,
    besideFile: otherFile(split, first),
    terminal: isMobile ? undefined : terminal,
    ...actions,
  };
};

export type CodePanesState = ReturnType<typeof useCodePanes>;
