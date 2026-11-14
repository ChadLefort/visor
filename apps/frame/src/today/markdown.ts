/**
 * A reply's markdown, as the frame shows it: paragraphs and line breaks, headings, bold, italic,
 * strikethrough, inline code, fenced code, lists nested in each other, quotes, rules, links (inline,
 * bare and images by their words) and tables. Anything else stays as its text. A reply is untrusted
 * text, so it never throws and each step only looks so far ahead: the work grows with the reply's
 * length times the nesting limits, never with its square.
 *
 * The native frame has the same parser in `logic/Markdown.kt`; both are tested against
 * `markdown-cases.ts`.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong' | 'em' | 'strike'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] }
  | { kind: 'break' };

export type Align = 'left' | 'center' | 'right' | undefined;

export type Block =
  | { kind: 'paragraph'; children: Inline[] }
  | { kind: 'heading'; level: number; children: Inline[] }
  | { kind: 'code'; lang: string | undefined; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'rule' }
  | { kind: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

/** How deep quotes and lists nest; deeper, their markers are text. */
const MAX_DEPTH = 6;

/** How deep emphasis and links nest; deeper, their markers are text. */
const MAX_INLINE = 6;

/** How far a link's words, address and title may run. */
const MAX_LABEL = 500;
const MAX_URL = 1000;

/**
 * A table wider than this shows as text; one with more cells, the header's included, ends there and
 * goes on as text. Each cell is a view on the native frame.
 */
const MAX_COLUMNS = 12;
const MAX_CELLS = 200;

const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

// What a bare address doesn't end on.
const TRAILING = '.,:;!?\'"*_~';

const isSpace = (char: string | undefined) => char === ' ' || char === '\n' || char === ' ';

const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{Nd}]/u.test(char);

/** Without spaces either side; tabs are spaces by now. */
const strip = (line: string) => {
  let start = 0;
  let end = line.length;

  while (start < end && line[start] === ' ') start++;

  while (end > start && line[end - 1] === ' ') end--;

  return line.slice(start, end);
};

const indentOf = (line: string) => {
  let count = 0;

  while (line[count] === ' ') count++;

  return count;
};

const isBlank = (line: string) => indentOf(line) === line.length;

const nextFilled = (lines: readonly string[], from: number) => {
  let index = from;

  while (index < lines.length && isBlank(lines[index] ?? '')) index++;

  return index;
};

const text = (value: string): Inline => ({ kind: 'text', text: value });

const isDigit = (char: string | undefined) => char !== undefined && char >= '0' && char <= '9';

/** Whether `value` starts with `prefix`, a lowercase ASCII one, in any case. */
const startsWithAscii = (value: string, prefix: string) =>
  value.length >= prefix.length &&
  [...prefix].every((char, at) => {
    const code = value.charCodeAt(at);

    return (code >= 65 && code <= 90 ? code + 32 : code) === char.charCodeAt(0);
  });

// Inline: tokens first (text, code, links, breaks and runs of `*`, `_` or `~`), then the runs paired.

type Delimiter = { kind: 'delim'; char: string; size: number; open: boolean; close: boolean };

type Token = Inline | Delimiter;

/** Where the run of `size` backticks closing a code span starts, from `from`, or -1. */
const closingTicks = (source: string, from: number, size: number) => {
  let at = source.indexOf('`', from);

  while (at >= 0) {
    let end = at;

    while (source[end] === '`') end++;

    if (end - at === size) return at;

    at = source.indexOf('`', end);
  }

  return -1;
};

const codeText = (raw: string) => {
  const flat = raw.replaceAll('\n', ' ');

  return flat.length >= 2 && flat.startsWith(' ') && flat.endsWith(' ') && strip(flat) !== ''
    ? flat.slice(1, -1)
    : flat;
};

/** `<https://…>` or `<mailto:…>`, its address and where it ends. */
const autolinkAt = (source: string, at: number) => {
  const limit = Math.min(source.length, at + MAX_URL);
  let end = at + 1;

  while (end < limit && source[end] !== '>' && source[end] !== '<' && !isSpace(source[end])) end++;

  if (source[end] !== '>') return undefined;

  const href = source.slice(at + 1, end);
  const scheme = ['http://', 'https://', 'mailto:'].find((each) => startsWithAscii(href, each));

  return scheme && href.length > scheme.length ? { href, end: end + 1 } : undefined;
};

/** A link's destination after its `](`, with an optional title, up to its `)`. */
const destinationAt = (source: string, from: number) => {
  let at = from;

  while (source[at] === ' ') at++;

  let href: string;

  if (source[at] === '<') {
    const start = at + 1;
    const limit = Math.min(source.length, start + MAX_URL);

    at = start;

    while (at < limit && source[at] !== '>' && source[at] !== '\n') at++;

    if (source[at] !== '>') return undefined;

    href = source.slice(start, at);
    at++;
  } else {
    const start = at;
    const limit = Math.min(source.length, start + MAX_URL);
    let parens = 0;

    while (at < limit && !isSpace(source[at])) {
      const char = source[at];

      if (char === '\\') at++;
      else if (char === '(') parens++;
      else if (char === ')') {
        if (parens === 0) break;

        parens--;
      }

      at++;
    }

    href = source.slice(start, Math.min(at, source.length));
  }

  while (source[at] === ' ') at++;

  const quote = source[at];

  if (quote === '"' || quote === "'") {
    const close = source.indexOf(quote, at + 1);

    if (close < 0 || close - at > MAX_LABEL) return undefined;

    at = close + 1;

    while (source[at] === ' ') at++;
  }

  return source[at] === ')' ? { href, end: at + 1 } : undefined;
};

/** `[words](address)` from its `[`: the words, the address and where it ends. */
const linkAt = (source: string, at: number) => {
  const limit = Math.min(source.length, at + MAX_LABEL);
  let level = 0;
  let end = at;

  for (; end < limit; end++) {
    const char = source[end];

    if (char === '\\') end++;
    else if (char === '[') level++;
    else if (char === ']') {
      level--;

      if (level === 0) break;
    }
  }

  if (end >= limit || source[end] !== ']' || source[end + 1] !== '(') return undefined;

  const destination = destinationAt(source, end + 2);

  return destination && { label: source.slice(at + 1, end), ...destination };
};

/** A bare `http://` or `https://` address at `at`, without the punctuation that ends a sentence. */
const bareUrlAt = (source: string, at: number) => {
  if (isWordChar(source[at - 1])) return undefined;

  const scheme = source.startsWith('https://', at) ? 8 : source.startsWith('http://', at) ? 7 : 0;

  if (!scheme) return undefined;

  const limit = Math.min(source.length, at + MAX_URL);
  let end = at + scheme;
  let opened = 0;
  let closed = 0;

  while (end < limit && !isSpace(source[end]) && source[end] !== '<' && source[end] !== '>') {
    if (source[end] === '(') opened++;
    else if (source[end] === ')') closed++;

    end++;
  }

  for (;;) {
    const last = source[end - 1] ?? '';

    if (TRAILING.includes(last)) end--;
    else if (last === ')' && closed > opened) {
      end--;
      closed--;
    } else break;
  }

  return end > at + scheme ? end : undefined;
};

const runOf = (source: string, at: number, char: string) => {
  let end = at;

  while (source[end] === char) end++;

  return end - at;
};

/** A run of `*`, `_` or `~` as a delimiter, or undefined when it's only text. */
const delimiterAt = (source: string, at: number, char: string, size: number) => {
  if (char === '~' ? size !== 2 : size > 3) return undefined;

  const before = source[at - 1];
  const after = source[at + size];
  const open = after !== undefined && !isSpace(after);
  const close = before !== undefined && !isSpace(before);

  // An underscore inside a word, as in snake_case, is a letter.
  return char === '_'
    ? { open: open && !isWordChar(before), close: close && !isWordChar(after) }
    : { open, close };
};

/** What the characters at a place are: a token, or words, and where they end. */
type Step = { token?: Token; words?: string; end: number };

/** A link, an image as a link, or a bare address at `at`. */
const linkStepAt = (source: string, at: number, depth: number): Step | undefined => {
  const char = source[at];

  if (char === '<') {
    const link = autolinkAt(source, at);

    return (
      link && {
        token: { kind: 'link', href: link.href, children: [text(link.href)] },
        end: link.end,
      }
    );
  }

  // An image shows its words as a link to it.
  const image = char === '!' && source[at + 1] === '[';

  if (char === '[' || image) {
    const link = linkAt(source, image ? at + 1 : at);

    if (!link) return undefined;

    // Its words hold no links of their own; without words, the address stands in.
    const children = strip(link.label)
      ? parseInline(link.label, depth + 1, false)
      : [text(link.href)];

    return { token: { kind: 'link', href: link.href, children }, end: link.end };
  }

  const end = char === 'h' ? bareUrlAt(source, at) : undefined;

  if (end === undefined) return undefined;

  const href = source.slice(at, end);

  return { token: { kind: 'link', href, children: [text(href)] }, end };
};

/**
 * A code span from its backticks to a run as long, or the backticks as words. `unclosed` holds
 * the runs with no closing run after them: none closes a later one either.
 */
const codeStepAt = (source: string, at: number, unclosed: Set<number>): Step => {
  const size = runOf(source, at, '`');
  const end = unclosed.has(size) ? -1 : closingTicks(source, at + size, size);

  if (end >= 0)
    return {
      token: { kind: 'code', text: codeText(source.slice(at + size, end)) },
      end: end + size,
    };

  unclosed.add(size);

  return { words: source.slice(at, at + size), end: at + size };
};

const delimiterStepAt = (source: string, at: number, char: string): Step => {
  const size = runOf(source, at, char);
  const flanks = delimiterAt(source, at, char, size);

  return flanks
    ? { token: { kind: 'delim', char, size, ...flanks }, end: at + size }
    : { words: source.slice(at, at + size), end: at + size };
};

const stepAt = (
  source: string,
  at: number,
  depth: number,
  links: boolean,
  unclosed: Set<number>,
): Step => {
  const char = source[at] ?? '';
  const next = source[at + 1];

  if (char === '\\' && next !== undefined && PUNCTUATION.includes(next))
    return { words: next, end: at + 2 };

  if (char === '\n') return { token: { kind: 'break' }, end: at + 1 };

  if (char === '`') return codeStepAt(source, at, unclosed);

  const link = links ? linkStepAt(source, at, depth) : undefined;

  if (link) return link;

  if (char === '*' || char === '_' || char === '~') return delimiterStepAt(source, at, char);

  return { words: char, end: at + 1 };
};

const tokenize = (source: string, depth: number, links: boolean) => {
  const tokens: Token[] = [];
  const unclosed = new Set<number>();
  let words = '';
  let at = 0;

  while (at < source.length) {
    const step = stepAt(source, at, depth, links, unclosed);

    if (step.words) words += step.words;

    if (step.token) {
      if (words) tokens.push(text(words));

      words = '';
      tokens.push(step.token);
    }

    at = step.end;
  }

  if (words) tokens.push(text(words));

  return tokens;
};

const append = (out: Inline[], inline: Inline) => {
  const last = out.at(-1);

  if (inline.kind === 'text' && last?.kind === 'text') last.text += inline.text;
  else out.push(inline);
};

const wrap = (delimiter: Delimiter, children: Inline[]): Inline => {
  if (delimiter.char === '~') return { kind: 'strike', children };

  if (delimiter.size === 1) return { kind: 'em', children };

  if (delimiter.size === 2) return { kind: 'strong', children };

  return { kind: 'strong', children: [{ kind: 'em', children }] };
};

/**
 * Pairs each run that opens with the first after it of the same character and length that closes,
 * the runs between them inside. A run with no such partner is text, and so is every later run of
 * its kind, which would look through the same tokens for nothing.
 */
const build = (tokens: readonly Token[], from: number, to: number, depth: number): Inline[] => {
  const out: Inline[] = [];
  const unmatched = new Set<string>();
  let at = from;

  while (at < to) {
    const token = tokens[at];

    if (!token) break;

    if (token.kind !== 'delim') {
      append(out, token);
      at++;
      continue;
    }

    const key = `${token.char}${token.size}`;

    if (token.open && depth < MAX_INLINE && !unmatched.has(key)) {
      let close = at + 1;

      for (; close < to; close++) {
        const candidate = tokens[close];

        if (
          candidate?.kind === 'delim' &&
          candidate.close &&
          candidate.char === token.char &&
          candidate.size === token.size
        )
          break;
      }

      if (close < to) {
        append(out, wrap(token, build(tokens, at + 1, close, depth + 1)));
        at = close + 1;
        continue;
      }

      unmatched.add(key);
    }

    append(out, text(token.char.repeat(token.size)));
    at++;
  }

  return out;
};

/** A line's or a cell's inline markdown; a link's words, `links` false, hold no links. */
const parseInline = (source: string, depth = 0, links = true): Inline[] => {
  if (depth > MAX_INLINE) return source ? [text(source)] : [];

  const tokens = tokenize(source, depth, links);

  return build(tokens, 0, tokens.length, depth);
};

// Blocks: each line is looked at once at each nesting level.

type Fence = { indent: number; char: string; size: number; lang: string | undefined };

const fenceOf = (line: string): Fence | undefined => {
  const indent = indentOf(line);
  const char = line[indent];

  if (indent > 3 || (char !== '`' && char !== '~')) return undefined;

  const size = runOf(line, indent, char);

  if (size < 3) return undefined;

  const info = strip(line.slice(indent + size));

  // A backtick fence's info never holds a backtick: "```js```" is inline code.
  if (char === '`' && info.includes('`')) return undefined;

  return { indent, char, size, lang: info.split(' ')[0] || undefined };
};

const closesFence = (line: string, fence: Fence) => {
  const rest = strip(line);

  return (
    indentOf(line) <= 3 && rest.length >= fence.size && runOf(rest, 0, fence.char) === rest.length
  );
};

const runOfEnd = (value: string, char: string) => {
  let count = 0;

  while (value[value.length - 1 - count] === char) count++;

  return count;
};

const headingOf = (line: string) => {
  const indent = indentOf(line);

  if (indent > 3) return undefined;

  const level = runOf(line, indent, '#');
  const after = line[indent + level];

  if (level < 1 || level > 6 || (after !== undefined && after !== ' ')) return undefined;

  let content = strip(line.slice(indent + level));
  const hashes = runOfEnd(content, '#');

  // A closing run of #s goes, when a space or nothing comes before it.
  if (hashes && (hashes === content.length || content[content.length - hashes - 1] === ' '))
    content = strip(content.slice(0, content.length - hashes));

  return { level, content };
};

const isRule = (line: string) => {
  if (indentOf(line) > 3) return false;

  const rest = strip(line);
  const char = rest[0];

  if (char !== '*' && char !== '-' && char !== '_') return false;

  let count = 0;

  for (const each of rest) {
    if (each === char) count++;
    else if (each !== ' ') return false;
  }

  return count >= 3;
};

const isQuote = (line: string) => line[indentOf(line)] === '>';

type Item = { indent: number; ordered: boolean; number: number; column: number; content: string };

/** A list item's marker, `-`, `*`, `+`, `1.` or `1)`, then a space or the line's end. */
const itemOf = (line: string): Item | undefined => {
  const indent = indentOf(line);
  const first = line[indent];
  let end = indent;

  if (first === '-' || first === '*' || first === '+') end++;
  else {
    while (isDigit(line[end]) && end - indent < 9) end++;

    if (end === indent || (line[end] !== '.' && line[end] !== ')')) return undefined;

    end++;
  }

  const gap = runOf(line, end, ' ');

  if (gap === 0 && end < line.length) return undefined;

  // Content past four spaces keeps them, as one space marks where it starts.
  const column = gap === 0 || gap > 4 ? end + 1 : end + gap;
  const ordered = isDigit(first);

  return {
    indent,
    ordered,
    number: ordered ? Number.parseInt(line.slice(indent, end - 1), 10) : 1,
    column,
    content: line.slice(Math.min(column, line.length)),
  };
};

const startsBlock = (line: string, depth: number) =>
  fenceOf(line) !== undefined ||
  headingOf(line) !== undefined ||
  isRule(line) ||
  (depth < MAX_DEPTH && (isQuote(line) || itemOf(line) !== undefined));

/** A table's row, split on its pipes; `\|` is a pipe in a cell. */
const cellsOf = (line: string) => {
  let row = strip(line);

  if (row.startsWith('|')) row = row.slice(1);

  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);

  const cells: string[] = [];
  let cell = '';

  for (let at = 0; at < row.length; at++) {
    const char = row[at];

    if (char === '\\' && row[at + 1] === '|') {
      cell += '|';
      at++;
    } else if (char === '|') {
      cells.push(strip(cell));
      cell = '';
    } else cell += char;
  }

  cells.push(strip(cell));

  return cells;
};

/** `---`, `:--`, `--:` or `:-:`. */
const isDelimiterCell = (cell: string) => {
  const start = cell.startsWith(':') ? 1 : 0;
  const end = cell.length > start && cell.endsWith(':') ? cell.length - 1 : cell.length;

  return end > start && runOf(cell, start, '-') === end - start;
};

const alignOf = (cell: string): Align => {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');

  return left && right ? 'center' : right ? 'right' : left ? 'left' : undefined;
};

/** A table's header and its delimiter row at `at`, as its columns' alignments. */
const tableAt = (lines: readonly string[], at: number) => {
  const head = lines[at] ?? '';
  const delimiter = lines[at + 1];

  if (!head.includes('|') || !delimiter?.includes('|')) return undefined;

  const cells = cellsOf(delimiter);

  if (cells.length > MAX_COLUMNS || !cells.every(isDelimiterCell)) return undefined;

  return cellsOf(head).length === cells.length ? cells.map(alignOf) : undefined;
};

const parseTable = (lines: readonly string[], at: number, align: Align[]) => {
  const fit = (line: string) => {
    const cells = cellsOf(line);

    return align.map((_, column) => parseInline(cells[column] ?? ''));
  };

  const rows: Inline[][][] = [];
  const most = Math.floor(MAX_CELLS / align.length) - 1;
  let next = at + 2;

  while (
    next < lines.length &&
    rows.length < most &&
    !isBlank(lines[next] ?? '') &&
    lines[next]?.includes('|')
  ) {
    rows.push(fit(lines[next] ?? ''));
    next++;
  }

  const block: Block = { kind: 'table', align, head: fit(lines[at] ?? ''), rows };

  return { block, next };
};

const parseFence = (lines: readonly string[], at: number, fence: Fence) => {
  const body: string[] = [];
  let next = at + 1;

  // An unclosed fence runs to the end.
  while (next < lines.length && !closesFence(lines[next] ?? '', fence)) {
    const line = lines[next] ?? '';

    body.push(line.slice(Math.min(fence.indent, indentOf(line))));
    next++;
  }

  const block: Block = { kind: 'code', lang: fence.lang, text: body.join('\n') };

  return { block, next: next + 1 };
};

const parseQuote = (lines: readonly string[], at: number, depth: number) => {
  const body: string[] = [];
  let next = at;

  while (next < lines.length) {
    const line = lines[next] ?? '';

    if (isQuote(line)) {
      const rest = line.slice(indentOf(line) + 1);

      body.push(rest.startsWith(' ') ? rest.slice(1) : rest);
    } else if (!isBlank(line) && !isBlank(body.at(-1) ?? '') && !startsBlock(line, depth))
      // A paragraph's lazy line, without its `>`.
      body.push(line);
    else break;

    next++;
  }

  const block: Block = { kind: 'quote', blocks: parseBlocks(body, depth + 1) };

  return { block, next };
};

/** Whether `line` belongs to `item`: indented to its content, or an item nested deeper. */
const continues = (line: string, item: Item) =>
  indentOf(line) >= item.column || (indentOf(line) > item.indent && itemOf(line) !== undefined);

/** One item's lines from `at`, without its marker and indent, and where it ends. */
const itemLines = (lines: readonly string[], at: number, item: Item, depth: number) => {
  const body = [item.content];
  let next = at + 1;

  while (next < lines.length) {
    const line = lines[next] ?? '';

    if (isBlank(line)) {
      const filled = nextFilled(lines, next);

      if (filled >= lines.length || !continues(lines[filled] ?? '', item)) break;

      while (next < filled) {
        body.push('');
        next++;
      }

      continue;
    }

    if (continues(line, item)) body.push(line.slice(Math.min(indentOf(line), item.column)));
    else if (!isBlank(body.at(-1) ?? '') && !startsBlock(line, depth)) body.push(line);
    else break;

    next++;
  }

  return { body, next };
};

const parseList = (lines: readonly string[], at: number, depth: number, first: Item) => {
  const items: Block[][] = [];
  let next = at;

  while (next < lines.length) {
    const line = lines[next] ?? '';
    const item = itemOf(line);

    if (!item || item.ordered !== first.ordered || isRule(line)) break;

    const { body, next: end } = itemLines(lines, next, item, depth);

    items.push(parseBlocks(body, depth + 1));
    next = end;

    // Blank lines between two items of the list.
    const filled = nextFilled(lines, next);
    const sibling = itemOf(lines[filled] ?? '');

    if (filled > next && (sibling?.ordered !== first.ordered || isRule(lines[filled] ?? ''))) break;

    next = filled;
  }

  const block: Block = { kind: 'list', ordered: first.ordered, start: first.number, items };

  return { block, next };
};

const parseParagraph = (lines: readonly string[], at: number, depth: number) => {
  const body = [strip(lines[at] ?? '')];
  let next = at + 1;

  while (
    next < lines.length &&
    !isBlank(lines[next] ?? '') &&
    !startsBlock(lines[next] ?? '', depth) &&
    !tableAt(lines, next)
  ) {
    body.push(strip(lines[next] ?? ''));
    next++;
  }

  const block: Block = { kind: 'paragraph', children: parseInline(body.join('\n')) };

  return { block, next };
};

/** The block at `at`, which always takes at least that line, and where the next one starts. */
const blockAt = (lines: readonly string[], at: number, depth: number) => {
  const line = lines[at] ?? '';
  const fence = fenceOf(line);

  if (fence) return parseFence(lines, at, fence);

  const heading = headingOf(line);

  if (heading) {
    const block: Block = {
      kind: 'heading',
      level: heading.level,
      children: parseInline(heading.content),
    };

    return { block, next: at + 1 };
  }

  if (isRule(line)) return { block: { kind: 'rule' } as const, next: at + 1 };

  if (depth < MAX_DEPTH && isQuote(line)) return parseQuote(lines, at, depth);

  const item = depth < MAX_DEPTH ? itemOf(line) : undefined;

  if (item) return parseList(lines, at, depth, item);

  const align = tableAt(lines, at);

  if (align) return parseTable(lines, at, align);

  return parseParagraph(lines, at, depth);
};

const parseBlocks = (lines: readonly string[], depth: number): Block[] => {
  const blocks: Block[] = [];
  let at = 0;

  while (at < lines.length) {
    if (isBlank(lines[at] ?? '')) {
      at++;
      continue;
    }

    const { block, next } = blockAt(lines, at, depth);

    blocks.push(block);
    at = next;
  }

  return blocks;
};

/** A reply's blocks. */
export const parseMarkdown = (source: string): Block[] =>
  parseBlocks(source.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').split('\n'), 0);

// The blocks as compact HTML-like text, which the shared cases compare on both frames.

const escape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const TAGS = { strong: 'b', em: 'i', strike: 's' } as const;

const describeInline = (inlines: readonly Inline[]): string =>
  inlines
    .map((inline) => {
      switch (inline.kind) {
        case 'text':
          return escape(inline.text);
        case 'code':
          return `<code>${escape(inline.text)}</code>`;
        case 'break':
          return '<br>';
        case 'link':
          return `<a href="${escape(inline.href)}">${describeInline(inline.children)}</a>`;
        default:
          return `<${TAGS[inline.kind]}>${describeInline(inline.children)}</${TAGS[inline.kind]}>`;
      }
    })
    .join('');

const describeCells = (tag: string, cells: readonly Inline[][], align: readonly Align[]) =>
  `<tr>${cells
    .map((cell, column) => {
      const side = align[column];

      return `<${tag}${side ? ` align="${side}"` : ''}>${describeInline(cell)}</${tag}>`;
    })
    .join('')}</tr>`;

const describeBlock = (block: Block): string => {
  switch (block.kind) {
    case 'paragraph':
      return `<p>${describeInline(block.children)}</p>`;
    case 'heading':
      return `<h${block.level}>${describeInline(block.children)}</h${block.level}>`;
    case 'code':
      return `<pre${block.lang ? ` lang="${escape(block.lang)}"` : ''}>${escape(block.text)}</pre>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : '';

      return `<${tag}${start}>${block.items.map((item) => `<li>${describeMarkdown(item)}</li>`).join('')}</${tag}>`;
    }
    case 'quote':
      return `<blockquote>${describeMarkdown(block.blocks)}</blockquote>`;
    case 'rule':
      return '<hr>';
    case 'table':
      return `<table>${describeCells('th', block.head, block.align)}${block.rows.map((row) => describeCells('td', row, block.align)).join('')}</table>`;
  }
};

/** The blocks as compact HTML-like text, for the shared cases. */
export const describeMarkdown = (blocks: readonly Block[]): string =>
  blocks.map(describeBlock).join('');
