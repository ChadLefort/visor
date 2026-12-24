import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { Columns2, ListChecks, Rows2, SquareTerminal, SwitchCamera, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { createTerminalTyping } from '../run/terminal-typing';
import { useRunTask } from '../run/useRunTask';
import {
  CLOSE_PANE,
  CODE_TERMINAL_PANE,
  OTHER_PANE,
  RUN_TASK,
  SPLIT_BELOW,
  SPLIT_RIGHT,
} from '../tab-commands';
import { useDirectoryTabs } from '../tabs/code-tabs';
import type { CodeSplit } from '../workspace/store';
import { changeSplit, paneFileAfter, useCodeSplit } from './code-split';
import { paneActions, secondHasFocus } from './pane-actions';
import type { CodePanesOptions, PaneActions } from './pane-actions';

const otherFile = (split: CodeSplit | undefined, first: string | undefined) => {
  if (!split || split.terminal) return undefined;

  return split.focus === 'second' ? first : split.file;
};

const followTabs = (
  { folder: directory, first, showFirst }: CodePanesOptions & { folder: string },
  split: CodeSplit,
  before: readonly string[],
  paths: readonly string[],
) => {
  const second = split.file && paneFileAfter(before, paths, split.file);

  if (second !== split.file) changeSplit(directory, { ...split, file: second });

  if (!first || split.focus !== 'second') return;

  const file = paneFileAfter(before, paths, first);

  if (file !== first) showFirst(file);
};

const useFollowTabs = (options: CodePanesOptions, split: CodeSplit | undefined) => {
  const { folder: directory } = options;
  const { paths } = useDirectoryTabs(directory);
  const seen = useRef({ folder: directory, paths });

  const follow = useEffectEvent(() => {
    const before = seen.current;

    seen.current = { folder: directory, paths };

    if (directory && split && before.folder === directory && before.paths !== paths) {
      followTabs({ ...options, folder: directory }, split, before.paths, paths);
    }
  });

  useEffect(() => follow(), [directory, paths]);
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
          label: definition('leader.close-pane').label,
          icon: X,
          run: closePane,
        },
        {
          id: OTHER_PANE,
          leader: 'leader.other-pane' as const,
          label: definition('leader.other-pane').label,
          icon: SwitchCamera,
          run: () => moveTo(split.focus === 'first' ? 'second' : 'first'),
        },
      ]
    : [
        {
          id: SPLIT_RIGHT,
          leader: 'leader.split-right' as const,
          label: definition('leader.split-right').label,
          icon: Columns2,
          run: () => openSplit('right'),
        },
        {
          id: SPLIT_BELOW,
          leader: 'leader.split-below' as const,
          label: definition('leader.split-below').label,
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
    label: definition('leader.run-task').label,
    icon: ListChecks,
    run: runTask,
  },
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
  const [typing] = useState(createTerminalTyping);

  useEffect(() => {
    if (!terminal) return;

    return typing.connect({ id: terminal, open: () => open(), reveal: () => reveal() });
  }, [terminal, typing]);

  return typing;
};

export const useCodePanes = (options: CodePanesOptions) => {
  const { folder: directory, first, terminal, isMobile } = options;
  const stored = useCodeSplit(directory);
  const split = isMobile ? undefined : stored;
  const actions = paneActions(options);
  const typing = useTerminalPort(options, actions);
  const runTask = useRunTask(directory, first, typing.type);
  const offered = !isMobile && directory;

  useFollowTabs(options, split);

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
    typing,
    ...actions,
  };
};

export type CodePanesState = ReturnType<typeof useCodePanes>;
