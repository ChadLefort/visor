import { diff } from '@codemirror/merge';
import type { ChangeSpec, Text } from '@codemirror/state';

/**
 * A run of lines that differ from HEAD. `first` to `last` are the lines now, counting from one; a
 * removal has none, so `last` is the line above and `first` the one below where they were.
 */
export type GitChange = {
  kind: 'added' | 'changed' | 'removed';
  first: number;
  last: number;
  /** What HEAD has in their place. */
  old: readonly string[];
};

// The diff works on text, so each line becomes one character, the same for the same line. A line
// only one side has can never stay, so each side's own lines share one character, which leaves the
// rest for lines both have. Past that many, a line just never matches.
const ONLY_HEAD = '\u0000';
const ONLY_NOW = '\u0001';
const FIRST_SHARED = 2;
const SURROGATES = 0xd8_00;
const PAST_SURROGATES = 0xe0_00;
const LAST_CODE = 0xff_ff;

const asText = (head: readonly string[], now: readonly string[]) => {
  const inHead = new Set(head);
  const shared = new Map<string, string>();
  let code = FIRST_SHARED;

  for (const line of now) {
    if (code > LAST_CODE) break;

    if (inHead.has(line) && !shared.has(line)) {
      shared.set(line, String.fromCharCode(code));
      code = code + 1 === SURROGATES ? PAST_SURROGATES : code + 1;
    }
  }

  const text = (lines: readonly string[], own: string) =>
    lines.map((line) => shared.get(line) ?? own).join('');

  return [text(head, ONLY_HEAD), text(now, ONLY_NOW)] as const;
};

// Past this many differing lines, the diff lines up long runs rather than every line, so rewriting
// a big file stays quick. A stretch 32 times as long reads as one change, past what Git's marks take.
const MAX_EXACT_EDITS = 4_000;

const changeKind = (old: number, now: number): GitChange['kind'] => {
  if (!old) return 'added';

  return now ? 'changed' : 'removed';
};

const sharedStart = (a: readonly string[], b: readonly string[]) => {
  let start = 0;

  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;

  return start;
};

const sharedEnd = (a: readonly string[], b: readonly string[], start: number) => {
  let end = 0;

  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end += 1;

  return end;
};

/** Where the file differs from HEAD, top to bottom, as Git would call each part. */
export const findChanges = (head: readonly string[], now: readonly string[]): GitChange[] => {
  // Typing changes a line or two of a big file, which needn't all become text first.
  const start = sharedStart(head, now);
  const end = sharedEnd(head, now, start);
  const before = head.slice(start, head.length - end);
  const after = now.slice(start, now.length - end);

  // Its tidying up can leave a change with nothing in it.
  return diff(...asText(before, after), { scanLimit: MAX_EXACT_EDITS }).flatMap(
    ({ fromA, toA, fromB, toB }) =>
      toA > fromA || toB > fromB
        ? [
            {
              kind: changeKind(toA - fromA, toB - fromB),
              first: start + fromB + 1,
              last: start + toB,
              old: before.slice(fromA, toA),
            },
          ]
        : [],
  );
};

/** The line a change's mark sits on: its first, or for a removal the one above where it was. */
export const markLine = ({ kind, first }: GitChange) =>
  kind === 'removed' ? Math.max(first - 1, 1) : first;

export const changeAt = (changes: readonly GitChange[], line: number) =>
  changes.find((change) =>
    change.kind === 'removed'
      ? markLine(change) === line
      : change.first <= line && line <= change.last,
  );

/** The next change past this line in a direction, going round the file as Vim's searches do. */
export const changeFrom = (
  changes: readonly GitChange[],
  line: number,
  direction: 'next' | 'previous',
) =>
  direction === 'next'
    ? (changes.find((change) => markLine(change) > line) ?? changes[0])
    : (changes.findLast((change) => markLine(change) < line) ?? changes.at(-1));

/** Where a line now was in HEAD, or undefined if HEAD doesn't have it. */
export const headLineOf = (changes: readonly GitChange[], line: number) => {
  let shift = 0;

  for (const { first, last, old } of changes) {
    if (first > line) break;

    if (line <= last) return undefined;

    shift += old.length - (last - first + 1);
  }

  return line + shift;
};

/** The edit that puts a change back as HEAD has it. A file's last line has no line break of its own. */
export const revertChange = (doc: Text, { first, last, old }: GitChange): ChangeSpec => {
  const text = old.join('\n');

  if (last < first)
    return first > doc.lines
      ? { from: doc.length, insert: `\n${text}` }
      : { from: doc.line(first).from, insert: `${text}\n` };

  if (old.length) return { from: doc.line(first).from, to: doc.line(last).to, insert: text };

  if (last < doc.lines) return { from: doc.line(first).from, to: doc.line(last + 1).from };

  return { from: first > 1 ? doc.line(first - 1).to : 0, to: doc.length };
};
