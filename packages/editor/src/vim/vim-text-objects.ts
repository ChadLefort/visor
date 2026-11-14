import type { SyntaxNode, Tree } from '@lezer/common';

/** LazyVim's mini.ai text objects, which all act on the nearest match or else the next one. */
export const TEXT_OBJECTS = ['q', '"', "'", '`', 'b', 'a', 'u', 'U', 'd', 'e', 'g', 'f', 'c', 'o'];

export type TextRange = { from: number; to: number };

type Span = TextRange & { inner: TextRange };

type Source = { text: string; at: number; tree?: Tree };

// The smallest one around the cursor, or else the next after it, or else the last before it.
const nearest = (spans: Span[], at: number) => {
  const around = spans
    .filter(({ from, to }) => from <= at && at < to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];

  if (around) return around;

  const after = spans.filter(({ from }) => from > at).sort((a, b) => a.from - b.from)[0];

  return after ?? spans.filter(({ to }) => to <= at).sort((a, b) => b.to - a.to)[0];
};

const within = (from: number, to: number): Span => ({
  from,
  to,
  inner: { from: from + 1, to: to - 1 },
});

const pairQuotes = (text: string, quote: string, offset: number) => {
  const spans: Span[] = [];
  let open = -1;

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === quote) {
      if (open < 0) open = index;
      else {
        spans.push(within(offset + open, offset + index + 1));
        open = -1;
      }
    }
  }

  return spans;
};

// A stray apostrophe shouldn't pair with one lines away, but a template string can span lines.
const quoteSpans = (text: string, quote: string) => {
  if (quote === '`') return pairQuotes(text, quote, 0);

  let offset = 0;

  return text.split('\n').flatMap((line) => {
    const spans = pairQuotes(line, quote, offset);

    offset += line.length + 1;

    return spans;
  });
};

const OPENERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const bracketSpans = (text: string) => {
  const open: Record<string, number[]> = { '(': [], '[': [], '{': [] };
  const spans: (Span & { bracket: string })[] = [];

  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    const opener = OPENERS[character];

    if (character in open) open[character]?.push(index);
    else if (opener) {
      const from = open[opener]?.pop();

      if (from !== undefined) spans.push({ ...within(from, index + 1), bracket: opener });
    }
  }

  return spans;
};

// Where the commas that separate this bracket's arguments are, skipping nested ones and strings.
const argumentCommas = (text: string, { from, to }: TextRange) => {
  const commas: number[] = [];
  let depth = 0;
  let quote = '';

  for (let index = from; index < to; index += 1) {
    const character = text.charAt(index);

    if (character === '\\') index += 1;
    else if (quote) quote = character === quote ? '' : quote;
    else if (`"'\``.includes(character)) quote = character;
    else if ('([{'.includes(character)) depth += 1;
    else if (')]}'.includes(character)) depth -= 1;
    else if (character === ',' && depth === 0) commas.push(index);
  }

  return commas;
};

const trimmed = (text: string, { from, to }: TextRange): TextRange => {
  const slice = text.slice(from, to);
  const start = from + (slice.length - slice.trimStart().length);

  return { from: start, to: Math.max(start, to - (slice.length - slice.trimEnd().length)) };
};

// An argument takes its own comma with it, or the one before it when it's the last.
const argumentObject = (text: string, at: number, inner: boolean): TextRange | undefined => {
  const bracket = nearest(bracketSpans(text), at);

  if (!bracket) return undefined;

  const { from, to } = bracket.inner;
  const commas = argumentCommas(text, bracket.inner);
  const index = commas.filter((comma) => comma < at).length;
  const start = index === 0 ? from : (commas[index - 1] ?? from) + 1;
  const end = commas[index] ?? to;
  const argument = trimmed(text, { from: start, to: end });

  if (inner) return argument;

  if (end < to) return { from: argument.from, to: trimmed(text, { from: end + 1, to }).from };

  return index > 0 ? { from: commas[index - 1] ?? from, to: argument.to } : argument;
};

const callSpans = (text: string, name: RegExp) =>
  bracketSpans(text).flatMap((span) => {
    if (span.bracket !== '(') return [];

    let from = span.from;

    while (from > 0 && name.test(text.charAt(from - 1))) from -= 1;

    return from === span.from ? [] : [{ ...span, from }];
  });

const matchSpans = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((match) => {
    const range = { from: match.index, to: match.index + match[0].length };

    return { ...range, inner: range };
  });

const wholeFile = (text: string): Span => {
  const leading = text.length - text.replace(/^(?:[ \t]*\n)+/, '').length;
  const end = text.trimEnd().length;

  return { from: 0, to: text.length, inner: { from: leading, to: Math.max(leading, end) } };
};

const BODY = /Block|Body|DeclarationList/;
const FUNCTION = /^(?:Function|Method|Arrow|Lambda|Closure|Func)/;
const CLASS = /^(?:Class|Struct|Interface|Enum|Impl|Trait)/;

const bodyOf = (node: SyntaxNode) => {
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (BODY.test(child.name)) return child;

  return node.name.startsWith('Arrow') ? node.lastChild : null;
};

const insideBody = (text: string, { from, to }: TextRange) => {
  const braced = text[from] === '{' && text[to - 1] === '}';
  const edge = braced || text[from] === ':' ? 1 : 0;

  return trimmed(text, { from: from + edge, to: to - (braced ? 1 : 0) });
};

const treeSpans = (text: string, tree: Tree, matches: (node: SyntaxNode) => TextRange | null) => {
  const spans: Span[] = [];

  tree.iterate({
    enter: ({ node }) => {
      const body = matches(node);

      if (body) spans.push({ from: node.from, to: node.to, inner: insideBody(text, body) });
    },
  });

  return spans;
};

const namedWithBody = (name: RegExp) => (node: SyntaxNode) =>
  name.test(node.name) ? bodyOf(node) : null;

const spansFor = (object: string, { text, tree }: Source): Span[] => {
  switch (object) {
    case 'q':
      return ['"', "'", '`'].flatMap((quote) => quoteSpans(text, quote));
    case '"':
    case "'":
    case '`':
      return quoteSpans(text, object);
    case 'b':
      return bracketSpans(text);
    case 'u':
      return callSpans(text, /[\w$.]/);
    case 'U':
      return callSpans(text, /[\w$]/);
    case 'd':
      return matchSpans(text, /\d+/g);
    case 'e':
      return matchSpans(text, /[A-Z]?[a-z0-9]+|[A-Z]+(?![a-z])/g);
    case 'g':
      return [wholeFile(text)];
    case 'f':
      return tree ? treeSpans(text, tree, namedWithBody(FUNCTION)) : [];
    case 'c':
      return tree ? treeSpans(text, tree, namedWithBody(CLASS)) : [];
    case 'o':
      return tree ? treeSpans(text, tree, (node) => (BODY.test(node.name) ? node : null)) : [];
    default:
      return [];
  }
};

/** The text a mini.ai object covers from the cursor: all of it, or `inner` for just what's inside. */
export const findTextObject = (
  object: string,
  inner: boolean,
  source: Source,
): TextRange | undefined => {
  if (object === 'a') return argumentObject(source.text, source.at, inner);

  const span = nearest(spansFor(object, source), source.at);

  return span && (inner ? span.inner : { from: span.from, to: span.to });
};

/** The nearest pair of one kind of bracket, for surround's keys. */
export const findBracket = (text: string, at: number, open: string): TextRange | undefined =>
  nearest(
    bracketSpans(text).filter(({ bracket }) => bracket === open),
    at,
  );

/** The nearest pair of one character, on one line unless it's a backtick. */
export const findQuoted = (text: string, at: number, quote: string): TextRange | undefined =>
  nearest(quoteSpans(text, quote), at);
