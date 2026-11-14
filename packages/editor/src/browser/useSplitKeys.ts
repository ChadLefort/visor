import type { KeyAction } from '@visor/shared/keybindings';
import { runCommand } from '@visor/ui/commands/registry';
import { createKeyReader, matchesAction } from '@visor/ui/keys/keymap';
import { KEY_OVERLAY, VIM_ATTRIBUTE, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';
import { useVimPreference } from '@visor/ui/vim/preference';
import { type KeyboardEvent, useState } from 'react';

import {
  CLOSE_PANE,
  CODE_TERMINAL_PANE,
  OTHER_PANE,
  SPLIT_BELOW,
  SPLIT_RIGHT,
} from '../tab-commands';
import type { CodeSplit, PaneName } from '../workspace/store';
import { type PaneMove, paneToward } from './code-split';

const MOVES = {
  'nav.pane-left': 'left',
  'nav.pane-right': 'right',
  'nav.pane-down': 'down',
  'nav.pane-up': 'up',
} as const satisfies Partial<Record<KeyAction, PaneMove>>;

const COMMANDS = {
  'nav.pane-other': OTHER_PANE,
  'nav.pane-close': CLOSE_PANE,
  'nav.split-right': SPLIT_RIGHT,
  'nav.split-below': SPLIT_BELOW,
  'app.code-terminal': CODE_TERMINAL_PANE,
} as const satisfies Partial<Record<KeyAction, string>>;

type SplitAction = keyof typeof MOVES | keyof typeof COMMANDS;

const ACTIONS = [...Object.keys(MOVES), ...Object.keys(COMMANDS)] as SplitAction[];

// Vim waits for what follows Ctrl-W, and this allows for looking for the key.
const WAIT_MS = 2000;

const isMove = (action: SplitAction): action is keyof typeof MOVES => action in MOVES;

const paneOf = (target: Element) =>
  (target.closest('[data-pane]')?.getAttribute('data-pane') ?? undefined) as PaneName | undefined;

// In normal or visual mode these are window keys. While typing Ctrl-W deletes a word, as it does at
// the command box, and in the middle of a command Vim's waiting for the key itself.
export const paneKeysAvailable = (target: Element) => {
  if (target.closest(KEY_OVERLAY)) return false;

  if (!target.matches('.cm-content')) return !isEditable(target);

  const mode = target.closest('[data-file-editor]')?.getAttribute(VIM_ATTRIBUTE.editor);

  return (
    (mode === 'normal' || Boolean(mode?.startsWith('visual'))) &&
    !target.closest(VIM_SELECTOR.pending)
  );
};

type SplitKeys = {
  split: CodeSplit | undefined;
  moveTo: (pane: PaneName) => void;
  focusTree: () => void;
  focusCode: () => void;
};

const moveToward = ({ split, moveTo }: SplitKeys, target: Element, move: PaneMove) => {
  const from = paneOf(target);
  const to = split && from ? paneToward(split.direction, from, move) : undefined;

  if (to) moveTo(to);

  return Boolean(to);
};

// A move with nowhere to go in the split goes on to the tree and back, which Ctrl-H and Ctrl-L do on
// their own further up. Ctrl-W's take the same trip here, since their letter would otherwise be Vim's.
const moveOut = ({ focusTree, focusCode }: SplitKeys, move: PaneMove) => {
  if (move === 'left') focusTree();
  else if (move === 'right') focusCode();
};

// A shell keeps its keys unless they go somewhere: Ctrl-L still clears it with no pane to the right.
const terminalKeys = (keys: SplitKeys, event: KeyboardEvent<HTMLElement>, target: Element) => {
  const move = (Object.keys(MOVES) as (keyof typeof MOVES)[]).find((action) =>
    matchesAction(event, action),
  );

  if (move ? moveToward(keys, target, MOVES[move]) : false) claim(event);
  else if (matchesAction(event, 'app.code-terminal') && runCommand(CODE_TERMINAL_PANE))
    claim(event);
};

const claim = (event: KeyboardEvent<HTMLElement>) => {
  event.preventDefault();
  event.stopPropagation();
};

// Whether the key's been used. Ctrl-H with nowhere to go here is left for further up.
const runAction = (keys: SplitKeys, action: SplitAction, target: Element, sequence: boolean) => {
  if (!isMove(action)) {
    runCommand(COMMANDS[action]);

    return true;
  }

  const moved = moveToward(keys, target, MOVES[action]);

  if (!moved && sequence) moveOut(keys, MOVES[action]);

  return moved || sequence;
};

/**
 * LazyVim's window keys with Vim mode on: Ctrl-H, J, K and L, and Vim's own under Ctrl-W. These come
 * before the editor, which has its own idea of some of them. Returns the handler for the capture phase.
 */
export const useSplitKeys = (keys: SplitKeys) => {
  const vim = useVimPreference();
  const [read] = useState(() => createKeyReader(ACTIONS, WAIT_MS));

  return (event: KeyboardEvent<HTMLElement>) => {
    const { target } = event;

    if (
      !vim ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(target instanceof Element)
    ) {
      read.reset();

      return;
    }

    if (target.closest('[data-terminal-pane]')) {
      terminalKeys(keys, event, target);

      return;
    }

    if (!paneKeysAvailable(target)) {
      read.reset();

      return;
    }

    const sequence = read.presses().length > 0;
    const action = read(event.nativeEvent);

    if (action && (action === 'pending' || runAction(keys, action, target, sequence))) claim(event);
  };
};
