import { findBracket, findQuoted, findTextObject, type TextRange } from './vim-text-objects';

export type Delimiters = { open: string; close: string };

type Edit = { from: number; to: number; insert: string };

export type SurroundEdit = { changes: Edit[]; cursor: number };

// As vim-surround: an opening bracket pads with a space, and a closing one or its letter doesn't.
const ADDED: Record<string, Delimiters> = {
  '(': { open: '( ', close: ' )' },
  ')': { open: '(', close: ')' },
  b: { open: '(', close: ')' },
  '[': { open: '[ ', close: ' ]' },
  ']': { open: '[', close: ']' },
  r: { open: '[', close: ']' },
  '{': { open: '{ ', close: ' }' },
  '}': { open: '{', close: '}' },
  B: { open: '{', close: '}' },
  '>': { open: '<', close: '>' },
  a: { open: '<', close: '>' },
};

const BRACKETS: Record<string, string> = {
  '(': '(',
  ')': '(',
  b: '(',
  '[': '[',
  ']': '[',
  r: '[',
  '{': '{',
  '}': '{',
  B: '{',
};

const PADDED = new Set(['(', '[', '{']);

const PUNCTUATION = /^[^\w\s]$/;

/** Keys that go on to ask for a tag's name, rather than being delimiters themselves. */
export const asksForTag = (key: string) => key === 't' || key === '<';

/** What a key puts around text. Any other punctuation goes on both sides, as it is. */
export const delimitersOf = (key: string): Delimiters | undefined => {
  const added = Object.hasOwn(ADDED, key) ? ADDED[key] : undefined;

  if (added) return added;

  return PUNCTUATION.test(key) ? { open: key, close: key } : undefined;
};

/** An opening and closing tag from what was typed, which can include attributes. */
export const tagDelimiters = (typed: string): Delimiters | undefined => {
  const name = /^[A-Za-z][\w.:-]*/.exec(typed.trim())?.[0];

  return name ? { open: `<${typed.trim()}>`, close: `</${name}>` } : undefined;
};

/** Whatever's around a place, and in a tag, where its name is. */
export type Surrounding = { open: TextRange; close: TextRange; name?: TextRange };

const TAG = /<(\/?)([A-Za-z][\w.:-]*)(?:"[^"]*"|'[^']*'|\{[^{}]*\}|[^<>"'{}])*?(\/?)>/g;

type OpenTag = { name: string; from: number; to: number };

const tagPairs = (text: string) => {
  const open: OpenTag[] = [];
  const pairs: Surrounding[] = [];

  for (const match of text.matchAll(TAG)) {
    const [whole, slash, name = '', selfClosing] = match;
    const from = match.index;
    const to = from + whole.length;

    if (!slash) {
      if (!selfClosing) open.push({ name, from, to });

      continue;
    }

    // A tag that's never closed, like <br>, is passed over.
    const at = open.findLastIndex((tag) => tag.name === name);
    const opener = open[at];

    if (!opener) continue;

    open.length = at;
    pairs.push({
      open: { from: opener.from, to: opener.to },
      close: { from, to },
      name: { from: opener.from + 1, to: opener.from + 1 + name.length },
    });
  }

  return pairs;
};

const onOneLine = (text: string, from: number, to: number) =>
  !text.slice(Math.min(from, to), Math.max(from, to)).includes('\n');

const nearestTag = (text: string, at: number) => {
  const pairs = tagPairs(text);

  const [around] = pairs
    .filter(({ open, close }) => open.from <= at && at < close.to)
    .sort((a, b) => a.close.to - a.open.from - (b.close.to - b.open.from));

  return (
    around ??
    pairs
      .filter(({ open }) => open.from > at && onOneLine(text, at, open.from))
      .sort((a, b) => a.open.from - b.open.from)[0]
  );
};

const angleBrackets = (text: string, at: number) => {
  const spans = [...text.matchAll(/<[^<>\n]*>/g)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
  }));

  return (
    spans.find(({ from, to }) => from <= at && at < to) ??
    spans.find(({ from }) => from > at && onOneLine(text, at, from))
  );
};

const spanFor = (key: string, text: string, at: number) => {
  const bracket = Object.hasOwn(BRACKETS, key) ? BRACKETS[key] : undefined;

  if (bracket) return findBracket(text, at, bracket);

  if (key === 'q') return findTextObject('q', false, { text, at });

  if (key === '<' || key === '>' || key === 'a') return angleBrackets(text, at);

  return PUNCTUATION.test(key) ? findQuoted(text, at, key) : undefined;
};

// The padding an opening bracket's key also takes, as far as the line goes.
const padded = (text: string, { from, to }: TextRange): Surrounding => {
  const inside = text.slice(from + 1, to - 1);
  const start = /^[^\S\n]*/.exec(inside)?.[0].length ?? 0;
  const end = /[^\S\n]*$/.exec(inside.slice(start))?.[0].length ?? 0;

  return { open: { from, to: from + 1 + start }, close: { from: to - 1 - end, to } };
};

/**
 * The delimiters a key means around a place: the nearest around it, or else the next on its line.
 * Further away could change text that isn't on the screen, so that counts as nothing found.
 */
export const findSurrounding = (key: string, text: string, at: number): Surrounding | undefined => {
  if (key === 't') return nearestTag(text, at);

  const span = spanFor(key, text, at);

  if (!span || span.to - span.from < 2) return undefined;

  if (!(span.from <= at && at < span.to) && !onOneLine(text, at, span.from)) return undefined;

  if (PADDED.has(key)) return padded(text, span);

  return {
    open: { from: span.from, to: span.from + 1 },
    close: { from: span.to - 1, to: span.to },
  };
};

export const deleteSurrounding = ({ open, close }: Surrounding): SurroundEdit => ({
  changes: [
    { ...open, insert: '' },
    { ...close, insert: '' },
  ],
  cursor: open.from,
});

export const changeSurrounding = (
  { open, close }: Surrounding,
  delimiters: Delimiters,
): SurroundEdit => ({
  changes: [
    { ...open, insert: delimiters.open },
    { ...close, insert: delimiters.close },
  ],
  cursor: open.from,
});

/** A tag renamed, keeping its attributes, as vim-surround does for a name ended with Enter. */
export const renameSurroundingTag = (
  { open, close, name }: Surrounding,
  typed: string,
): SurroundEdit => ({
  changes: [
    { ...(name ?? open), insert: typed },
    { ...close, insert: `</${typed}>` },
  ],
  cursor: open.from,
});

/** Adds delimiters around a range. A whole line's don't take in its indent or its line break. */
export const addSurrounding = (
  text: string,
  range: TextRange,
  { open, close }: Delimiters,
  linewise = false,
): SurroundEdit => {
  const slice = text.slice(range.from, range.to);
  const from = linewise ? range.from + (slice.length - slice.trimStart().length) : range.from;
  const to = linewise ? Math.max(from, range.from + slice.trimEnd().length) : range.to;

  return {
    changes: [
      { from, to: from, insert: open },
      { from: to, to, insert: close },
    ],
    cursor: from,
  };
};
