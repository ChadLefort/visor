import { createContext, type RefCallback } from 'react';

/**
 * Where a streaming reply's cursor goes, as a character the parser keeps as text and the streaming
 * components draw as the cursor. A private use character, so no reply has one of its own.
 */
export const CURSOR_MARK = String.fromCharCode(0xe000);

// A list item, heading or quote with nothing in it yet takes the cursor once its space arrives.
const BLOCK_MARKER = /^\s*([-*+]|\d+[.)]|#{1,6}|>)$/;

/** The line under a table's header that makes it a table, like `| --- | :-: |`. */
export const TABLE_DIVIDER = /^(?=.*\|)\s*\|?\s*:?-+:?\s*(\|\s*:?-*:?\s*)*\|?\s*$/;

// A fence, a rule or underline, or a table's divider line stops being one with anything else on it.
const STRUCTURE = [/^\s*(`{3,}|~{3,})/, /^\s*(-{2,}|={2,}|\*{3,}|_{3,})\s*$/, TABLE_DIVIDER];

/**
 * `text` with the cursor right after its last word, inside whatever block that word is in, or
 * `undefined` where a mark would change what the text means, like on a fence or a table divider.
 */
export const withCursor = (text: string) => {
  const trailing = /\s*$/.exec(text)?.[0] ?? '';
  const body = text.slice(0, text.length - trailing.length);
  const line = body.slice(body.lastIndexOf('\n') + 1);

  if (STRUCTURE.some((pattern) => pattern.test(line))) return undefined;

  // After the space that makes `-` or `##` a list item or heading; otherwise after the last word.
  if (!trailing.includes('\n') && BLOCK_MARKER.test(line)) return text + CURSOR_MARK;

  return body + CURSOR_MARK + trailing;
};

/** `text` without the cursor's mark, for what isn't drawn as words, like code and link targets. */
export const withoutCursor = (text: string) => text.replace(CURSOR_MARK, '');

/**
 * Where a typing reply adds the letters it types between renders: an element holding the text
 * before the cursor's mark, so they show before the cursor without the reply drawing again
 * (`useRevealedText`).
 */
export const StreamRun = createContext<
  ((before: string) => RefCallback<HTMLSpanElement>) | undefined
>(undefined);
