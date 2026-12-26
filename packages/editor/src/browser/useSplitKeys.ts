import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { objectKeys } from '@visor/shared/object-keys';
import { hasShortcut, runCommand } from '@visor/ui/commands/registry';
import { createKeyReader, matchesAction } from '@visor/ui/keys/keymap';
import { KEY_OVERLAY, lightNode, VIM_ATTRIBUTE, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';
import { useVimPreference } from '@visor/ui/vim/preference';
import { useState } from 'react';
import type { KeyboardEvent } from 'react';

import {
  CLOSE_PANE,
  CODE_TERMINAL_PANE,
  OTHER_PANE,
  SPLIT_BELOW,
  SPLIT_RIGHT,
} from '../tab-commands';
import { PANE_NAMES } from '../workspace/store';
import type { CodeSplit, PaneName } from '../workspace/store';
import { paneToward } from './code-split';
import type { PaneMove } from './code-split';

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

const ACTIONS: SplitAction[] = [...objectKeys(MOVES), ...objectKeys(COMMANDS)];

const WAIT_MS = 2000;

const isMove = (action: SplitAction): action is keyof typeof MOVES => action in MOVES;

const lightElement = (target: Element) => {
  const node = lightNode(target);

  return node instanceof Element ? node : target;
};

const paneOf = (target: Element) => {
  const pane = lightElement(target).closest('[data-pane]')?.getAttribute('data-pane');

  return PANE_NAMES.find((name) => name === pane);
};

// In normal or visual mode these are window keys. While typing Ctrl-W deletes a word, as it does at
// the command box, and in the middle of a command Vim's waiting for the key itself.
const paneKeysAvailable = (target: Element) => {
  const light = lightElement(target);

  if (light.closest(KEY_OVERLAY)) return false;

  if (!target.matches('.cm-content')) return !isEditable(target);

  const mode = light.closest('[data-file-editor]')?.getAttribute(VIM_ATTRIBUTE.editor);

  return (
    (mode === 'normal' || Boolean(mode?.startsWith('visual'))) &&
    !light.closest(VIM_SELECTOR.pending)
  );
};

type SplitKeys = {
  split: CodeSplit | undefined;
  moveTo: (pane: PaneName) => void;
  focusTree: () => void;
  focusCode: () => void;
  leave?: (target: Element, move: PaneMove) => boolean;
  movePane?: ((action: KeyAction) => void) | undefined;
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
  const action = objectKeys(MOVES).find((move) => matchesAction(event, move));
  const move = action && MOVES[action];

  if (move && (moveToward(keys, target, move) || keys.leave?.(target, move))) claim(event);
  else if (matchesAction(event, 'app.code-terminal') && runCommand(CODE_TERMINAL_PANE)) {
    claim(event);
  }
};

const claim = (event: KeyboardEvent<HTMLElement>) => {
  event.preventDefault();
  event.stopPropagation();
};

const runAction = (keys: SplitKeys, action: SplitAction, target: Element, sequence: boolean) => {
  if (!isMove(action)) {
    runCommand(COMMANDS[action]);

    return true;
  }

  if (keys.movePane) {
    keys.movePane(action);

    return true;
  }

  const direction = MOVES[action];

  if (moveToward(keys, target, direction)) return true;

  if (keys.leave) return keys.leave(target, direction) || sequence;

  if (sequence) moveOut(keys, direction);

  return sequence;
};

export const useSplitKeys = (keys: SplitKeys) => {
  const vim = useVimPreference();
  const [read] = useState(() => createKeyReader(ACTIONS, WAIT_MS));

  return (event: KeyboardEvent<HTMLElement>) => {
    const [raw] = event.nativeEvent.composedPath();
    const target = raw instanceof Element ? raw : event.target;

    if (
      !vim ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(target instanceof Element)
    ) {
      read.reset();

      return;
    }

    if (lightElement(target).closest('[data-terminal-pane]')) {
      terminalKeys(keys, event, target);

      return;
    }

    if (!paneKeysAvailable(target)) {
      read.reset();

      return;
    }

    const sequence = read.presses().length > 0;

    if (!sequence && hasShortcut(event.nativeEvent)) {
      read.reset();

      return;
    }

    const action = read(event.nativeEvent);

    if (action && (action === 'pending' || runAction(keys, action, target, sequence))) claim(event);
  };
};
