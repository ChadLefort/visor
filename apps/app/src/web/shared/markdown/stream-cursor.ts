import { createContext, type RefCallback } from 'react';

/** A private use character, so no reply has one of its own. */
export const CURSOR_MARK = String.fromCharCode(0xe000);

const BLOCK_MARKER = /^\s*([-*+]|\d+[.)]|#{1,6}|>)$/;

export const TABLE_DIVIDER = /^(?=.*\|)\s*\|?\s*:?-+:?\s*(\|\s*:?-*:?\s*)*\|?\s*$/;

// A fence, a rule or underline, or a table's divider line stops being one with anything else on it.
const STRUCTURE = [/^\s*(`{3,}|~{3,})/, /^\s*(-{2,}|={2,}|\*{3,}|_{3,})\s*$/, TABLE_DIVIDER];

/** `text` with the cursor after its last word, or `undefined` where a mark would change what the text means. */
export const withCursor = (text: string) => {
  const trailing = /\s*$/.exec(text)?.[0] ?? '';
  const body = text.slice(0, text.length - trailing.length);
  const line = body.slice(body.lastIndexOf('\n') + 1);

  if (STRUCTURE.some((pattern) => pattern.test(line))) return undefined;

  // After the space that makes `-` or `##` a list item or heading; otherwise after the last word.
  if (!trailing.includes('\n') && BLOCK_MARKER.test(line)) return text + CURSOR_MARK;

  return body + CURSOR_MARK + trailing;
};

export const withoutCursor = (text: string) => text.replace(CURSOR_MARK, '');

/** Gives a typing reply the element holding the text before the cursor (`useRevealedText`). */
export const StreamRun = createContext<
  ((before: string) => RefCallback<HTMLSpanElement>) | undefined
>(undefined);
