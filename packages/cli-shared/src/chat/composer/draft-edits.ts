import type { TextareaRenderable } from '@opentui/core';

import { continueLine } from './continue-line';

export type DraftEdit = { content: string; cursor: number };

export const cursorIndex = ({ editBuffer, cursorOffset }: TextareaRenderable) =>
  editBuffer.cellOffsetToStringIndex(cursorOffset);

export const placeDraft = (box: TextareaRenderable, { content, cursor }: DraftEdit) => {
  box.replaceText(content);
  box.cursorOffset = box.editBuffer.stringIndexToCellOffset(cursor);
};

const wrapInCode = (box: TextareaRenderable): DraftEdit | undefined => {
  const selection = box.getSelection();

  if (!selection) return undefined;

  const text = box.plainText;
  const from = box.editBuffer.cellOffsetToStringIndex(selection.start);
  const to = box.editBuffer.cellOffsetToStringIndex(selection.end);

  box.clearSelection();

  return {
    content: `${text.slice(0, from)}\`${text.slice(from, to)}\`${text.slice(to)}`,
    cursor: to + 2,
  };
};

export const formatDraft = (box: TextareaRenderable, key: string) => {
  if (key === '`') return wrapInCode(box);

  return key === 'shift+return' || key === 'linefeed'
    ? continueLine(box.plainText, cursorIndex(box))
    : undefined;
};
