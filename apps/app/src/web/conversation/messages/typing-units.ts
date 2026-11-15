import { TABLE_DIVIDER } from '@/web/shared/markdown/stream-cursor';

import { closes, type Fence, fenceAt } from './streaming-markdown';

/**
 * A stretch of a streaming reply that types as one word, ending at `end`. It types a letter at a
 * time from `from`, everything before which shows with that first letter: the space and any list
 * marker, heading marks or code fence ahead of it. When `from` is `end`, it shows whole.
 */
export type TypingUnit = { from: number; end: number };

const WORDY = /[\p{L}\p{N}]/u;

// A list item, heading or quote marker at the start of a line, which shows with the word after it.
const LEAD_MARKER = /^(?:[-*+]|\d+[.)]|#{1,6}|>)$/;

// Characters that mean something to Markdown inside a word. A word with any shows whole, so no
// half of a link, code span, emphasis or character reference ever shows as its raw syntax.
const MARKUP = /[*_`[\]~<>&\\|!]/;
const TABLE_ROW = /^\s*\|/;
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

// More openers than closers of a single `*` or `_`, which emphasise only between word edges.
const openEmphasis = (text: string, mark: string) => {
  const opener = new RegExp(`(?:^|[\\s([{])\\${mark}(?=\\S)`, 'g');
  const closer = new RegExp(`(?<=\\S)\\${mark}(?=$|[\\s.,;:!?)\\]}])`, 'g');

  return count(text, opener) > count(text, closer);
};

/**
 * Whether `line` ends inside a code span, emphasis, strikethrough or link, where cutting it would
 * show the syntax as text until the rest arrived.
 */
export const opensInline = (line: string) => {
  if (count(line, /`+/g) % 2) return true;

  const plain = line.replace(/(`+)[^`]*?\1/g, '');

  if (count(plain, /\*\*/g) % 2 || count(plain, /__/g) % 2 || count(plain, /~~/g) % 2) return true;

  const single = plain.replace(/\*\*|__/g, '');

  if (openEmphasis(single, '*') || openEmphasis(single, '_')) return true;

  return plain.lastIndexOf('[') > plain.lastIndexOf(']') || /\]\([^)]*$/.test(plain);
};

/**
 * How far a reply has got: still `streaming`, `rested` long enough that its last plain word is
 * taken as whole, or `ended`, when everything left shows.
 */
export type Progress = 'streaming' | 'rested' | 'ended';

type Scan = {
  text: string;
  progress: Progress;
  units: TypingUnit[];
  /** Where the next unit starts: everything before it has typed. */
  start: number;
  /** Where the next unit's first word starts, once it has one. */
  word?: number;
  /** The code fence the scan is inside. */
  fence?: Fence;
  /** Where a table's possible header line ends, while it waits for the line under it. */
  header?: number;
  /** Whether the line before was a table row. */
  row: boolean;
};

type Line = { text: string; start: number; end: number; last: boolean; whole: boolean };

const push = (scan: Scan, end: number, whole: boolean) => {
  const word = scan.word ?? end;

  scan.units.push({ from: whole ? end : Math.min(end, word + 1), end });
  scan.start = end;
  scan.word = undefined;
};

/** A line's words, each a unit once it's whole and closes whatever syntax it opened. */
const scanWords = (scan: Scan, { text: line, start, last }: Line) => {
  const tokens = [...line.matchAll(/\S+/g)];

  for (const [index, token] of tokens.entries()) {
    const text = token[0];
    const at = start + token.index;
    const final = index === tokens.length - 1;

    if ((index === 0 && LEAD_MARKER.test(text)) || !WORDY.test(text)) continue;

    scan.word ??= at;

    // The line's last word may still be arriving, until a line break or the end says it isn't. A
    // rest says so only for a plain word: half of a link or an entity would show as its syntax.
    const arriving = final && last && token.index + text.length === line.length;

    if (
      arriving &&
      scan.progress !== 'ended' &&
      (scan.progress === 'streaming' || MARKUP.test(text))
    )
      return false;

    if (opensInline(line.slice(0, token.index + text.length))) continue;

    const end = final
      ? start + line.length + (last ? 0 : 1)
      : (tokens[index + 1]?.index ?? 0) + start;

    push(scan, end, MARKUP.test(scan.text.slice(scan.word, at + text.length)));
  }

  return true;
};

// A code block's line, each a unit once whole; the closing fence shows with what comes next.
const scanCode = (scan: Scan, fence: Fence, line: Line) => {
  if (closes(line.text, fence)) {
    scan.fence = undefined;

    return true;
  }

  if (!line.whole) return false;

  if (line.text.trim()) scan.word ??= line.start + line.text.search(/\S/);

  push(scan, line.end, !line.text.trim());

  return true;
};

/**
 * The line under a table's possible header: a divider shows with the header, as a table, and
 * anything else shows the header as the line of text it is. False while it can't tell yet.
 */
const settleHeader = (scan: Scan, header: number, line: Line) => {
  if (!line.whole && /^[\s|:-]*$/.test(line.text)) return false;

  const divider = TABLE_DIVIDER.test(line.text);

  push(scan, divider ? line.end : header, true);
  scan.header = undefined;

  return divider ? 'divider' : true;
};

// One line's units; false once nothing after it can be a unit yet.
const scanLine = (scan: Scan, line: Line) => {
  if (scan.header !== undefined) {
    const settled = settleHeader(scan, scan.header, line);

    if (settled !== true) return settled === 'divider';
  }

  const inRow = scan.row;

  scan.row = !scan.fence && TABLE_ROW.test(line.text);

  if (scan.fence) return scanCode(scan, scan.fence, line);

  scan.fence = fenceAt(line.text);

  if (scan.fence) return true;

  if (scan.row && !inRow) {
    scan.header = line.end;

    return true;
  }

  return scanWords(scan, line);
};

/**
 * Splits a streaming reply into what types as one word: each word with the space after it, a code
 * block a line at a time, and a word that would show broken Markdown halfway (a link, a code span,
 * emphasis) whole, through where its syntax closes. A table's header waits for the divider under
 * it, so it never shows as a line of pipes. Until the reply has ended, a last line still arriving
 * isn't a unit, and neither is anything waiting for its syntax to close. It starts at `from`, which
 * has to be where a block starts, outside any code fence, like `splitStreaming`'s split.
 */
export const typingUnits = (text: string, progress: Progress, from = 0): TypingUnit[] => {
  const scan: Scan = { text, progress, units: [], start: from, row: false };
  const ended = progress === 'ended';
  const lines = text.slice(from).split('\n');
  let start = from;

  for (const [index, line] of lines.entries()) {
    const last = index === lines.length - 1;
    const end = start + line.length + (last ? 0 : 1);

    if (!scanLine(scan, { text: line, start, end, last, whole: !last || ended })) break;

    start = end;
  }

  if (ended && scan.start < text.length) push(scan, text.length, true);

  return scan.units;
};
