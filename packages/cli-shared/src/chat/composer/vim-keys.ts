import type { TextareaRenderable } from '@opentui/core';

import { cursorIndex } from './draft-edits';

type VimMoves = {
  insert: () => void;
  leave: () => void;
};

const OPERATORS = new Set(['d', 'c', 'g']);

const lineOf = (box: TextareaRenderable) =>
  box.plainText.slice(0, box.cursorOffset).split('\n').length;

const TO_WORD_END =
  /^.\s*(?:[\p{L}\p{N}_]*(?=[\p{L}\p{N}_])|[^\p{L}\p{N}_\s]*(?=[^\p{L}\p{N}_\s]))/su;

const toWordEnd = (box: TextareaRenderable) => {
  const at = cursorIndex(box);
  const [passed = ''] = TO_WORD_END.exec(box.plainText.slice(at)) ?? [];

  box.cursorOffset = box.editBuffer.stringIndexToCellOffset(at + passed.length);
};

const operated = (operator: string, key: string, box: TextareaRenderable, { insert }: VimMoves) => {
  if (operator === 'g') {
    if (key === 'g') box.gotoBufferHome();

    return;
  }

  const cuts: Record<string, () => unknown> = {
    d: () => box.deleteLine(),
    c: () => {
      box.gotoLineHome();
      box.deleteToLineEnd();
    },
    w: () => box.deleteWordForward(),
    b: () => box.deleteWordBackward(),
    $: () => box.deleteToLineEnd(),
    0: () => box.deleteToLineStart(),
  };

  const cut = key === operator || !OPERATORS.has(key) ? cuts[key] : undefined;

  cut?.();

  if (cut && operator === 'c') insert();
};

const normalKeys = (
  box: TextareaRenderable,
  { insert, leave }: VimMoves,
): Record<string, () => unknown> => ({
  h: () => box.moveCursorLeft(),
  l: () => box.moveCursorRight(),
  j: () => box.moveCursorDown(),
  k: () => (lineOf(box) === 1 ? leave() : box.moveCursorUp()),
  w: () => box.moveWordForward(),
  e: () => toWordEnd(box),
  b: () => box.moveWordBackward(),
  0: () => box.gotoLineHome(),
  $: () => box.gotoLineEnd(),
  G: () => box.gotoBufferEnd(),
  x: () => box.deleteChar(),
  X: () => box.deleteCharBackward(),
  D: () => box.deleteToLineEnd(),
  u: () => box.undo(),
  'ctrl+r': () => box.redo(),
  i: insert,
  a: () => {
    box.moveCursorRight();
    insert();
  },
  A: () => {
    box.gotoLineEnd();
    insert();
  },
  I: () => {
    box.gotoLineHome();
    insert();
  },
  C: () => {
    box.deleteToLineEnd();
    insert();
  },
  o: () => {
    box.gotoLineEnd();
    box.newLine();
    insert();
  },
  O: () => {
    box.gotoLineHome();
    box.newLine();
    box.moveCursorUp();
    insert();
  },
  up: () => (lineOf(box) === 1 ? leave() : box.moveCursorUp()),
  down: () => box.moveCursorDown(),
  left: () => box.moveCursorLeft(),
  right: () => box.moveCursorRight(),
});

export const createVimKeys = () => {
  let operator: string | undefined;

  return (key: string, box: TextareaRenderable, moves: VimMoves) => {
    if (operator) {
      const pending = operator;

      operator = undefined;
      operated(pending, key, box, moves);

      return;
    }

    if (OPERATORS.has(key)) {
      operator = key;

      return;
    }

    normalKeys(box, moves)[key]?.();
  };
};
