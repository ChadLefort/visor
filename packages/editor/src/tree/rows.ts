import { FILE_TREE_TAG_NAME } from '@pierre/trees';
import type { FileTree } from '@pierre/trees';
import { deepActiveElement } from '@visor/ui/vim/keys';
import type { MotionKey } from '@visor/ui/vim/motions';
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';

import { plainPath, topMost } from './paths';

/** How the tree lays out its rows, which the iPhone's `FileTree` follows from `file-tree.fixtures.json`. */
export const TREE_ROWS = {
  flattenEmptyDirectories: true,
  fileTreeSearchMode: 'hide-non-matches',
} as const;

export const entriesAt = (model: FileTree, path: string) => {
  const selected = model.getSelectedPaths().map(plainPath);

  return selected.length > 1 && selected.includes(path) ? topMost(selected) : [path];
};

export const focusRow = (holder: HTMLElement | null) =>
  requestAnimationFrame(() =>
    holder
      ?.querySelector(FILE_TREE_TAG_NAME)
      ?.shadowRoot?.querySelector<HTMLElement>('button[tabindex="0"]')
      ?.focus(),
  );

const held = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey;

const NOT_WHILE_MARKING = new Set(['a', 'A', 'r', 'u', 'l', 'o', 'Enter', '/']);

const extendBy = (key: 'ArrowDown' | 'ArrowUp', times: number) => {
  for (let at = 0; at < times; at += 1) {
    deepActiveElement()?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
  }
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

export const useRowMarking = (
  model: FileTree,
  quietly: (change: () => void) => void,
  showing: () => string | undefined,
) => {
  const { isMarking, stop, letGo, toggle } = useMarkingSelection(model, quietly, showing);

  const answers = (key: string) => {
    if (key === 'v') return toggle;

    if (key === 'Escape' && (isMarking() || model.getSelectedPaths().length > 1)) return letGo;

    if (isMarking() && NOT_WHILE_MARKING.has(key)) return () => {};
  };

  return {
    stop,
    key: (event: KeyboardEvent, claim: () => void) => {
      const answer = held(event) ? undefined : answers(event.key);

      if (event.key === 'd') stop();

      if (!answer) return false;

      claim();
      answer();

      return true;
    },
    extend: ({ motion, count }: MotionKey) => {
      if (!isMarking()) return false;

      if (motion === 'down') extendBy('ArrowDown', count ?? 1);
      else if (motion === 'up') extendBy('ArrowUp', count ?? 1);

      return true;
    },
  };
};
