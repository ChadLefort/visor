import { FILE_TREE_TAG_NAME, type FileTree } from '@pierre/trees';
import { deepActiveElement } from '@visor/ui/vim/keys';
import type { MotionKey } from '@visor/ui/vim/motions';
import { type KeyboardEvent, useRef } from 'react';

import { plainPath, topMost } from './paths';

/** How the tree lays out its rows, which the iPhone's `FileTree` follows from `file-tree.fixtures.json`. */
export const TREE_ROWS = {
  flattenEmptyDirectories: true,
  fileTreeSearchMode: 'hide-non-matches',
} as const;

/** What an action on this row acts on: all that's selected if it's one of several, or just it. */
export const entriesAt = (model: FileTree, path: string) => {
  const selected = model.getSelectedPaths().map(plainPath);

  return selected.length > 1 && selected.includes(path) ? topMost(selected) : [path];
};

/** Gives the keys back to the tree's own row, inside its shadow root. */
export const focusRow = (holder: HTMLElement | null) =>
  requestAnimationFrame(() =>
    holder
      ?.querySelector(FILE_TREE_TAG_NAME)
      ?.shadowRoot?.querySelector<HTMLElement>('button[tabindex="0"]')
      ?.focus(),
  );

const held = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey;

// Marking rows has no use for what would leave them behind.
const NOT_WHILE_MARKING = new Set(['a', 'A', 'r', 'u', 'l', 'o', 'Enter', '/']);

const extendBy = (key: 'ArrowDown' | 'ArrowUp', times: number) => {
  for (let at = 0; at < times; at += 1)
    deepActiveElement()?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
};

const useMarkingSelection = (
  model: FileTree,
  quietly: (change: () => void) => void,
  showing: () => string | undefined,
) => {
  const marking = useRef(false);

  const letGo = () => {
    marking.current = false;
    quietly(() => {
      for (const path of model.getSelectedPaths()) model.getItem(path)?.deselect();

      const file = showing();

      if (file) model.getItem(file)?.select();
    });
  };

  const start = () => {
    const focused = model.getFocusedItem();

    if (!focused) return;

    marking.current = true;
    quietly(() => {
      for (const path of model.getSelectedPaths()) model.getItem(path)?.deselect();

      focused.select();
    });
  };

  const toggle = () => {
    if (marking.current) letGo();
    else start();
  };

  return {
    isMarking: () => marking.current,
    stop: () => {
      marking.current = false;
    },
    letGo,
    toggle,
  };
};

/**
 * `v` in the tree, as in Vim: it marks the row, `j` and `k` take in more, `d` acts on them all, and
 * `v` or Esc lets go, going back to the file showing. Esc does that for rows picked with the mouse too.
 */
export const useRowMarking = (
  model: FileTree,
  quietly: (change: () => void) => void,
  showing: () => string | undefined,
) => {
  const { isMarking, stop, letGo, toggle } = useMarkingSelection(model, quietly, showing);

  // Esc only has something to let go of when there's more than the file showing.
  const answers = (key: string) => {
    if (key === 'v') return toggle;

    if (key === 'Escape' && (isMarking() || model.getSelectedPaths().length > 1)) return letGo;

    if (isMarking() && NOT_WHILE_MARKING.has(key)) return () => {};
  };

  return {
    stop,
    /** Whether the keys were its to answer. `d` goes on to act on what's marked, which ends it. */
    key: (event: KeyboardEvent, claim: () => void) => {
      const answer = held(event) ? undefined : answers(event.key);

      if (event.key === 'd') stop();

      if (!answer) return false;

      claim();
      answer();

      return true;
    },
    /** A motion while marking, which takes in rows rather than only moving between them. */
    extend: ({ motion, count }: MotionKey) => {
      if (!isMarking()) return false;

      if (motion === 'down') extendBy('ArrowDown', count ?? 1);
      else if (motion === 'up') extendBy('ArrowUp', count ?? 1);

      return true;
    },
  };
};
