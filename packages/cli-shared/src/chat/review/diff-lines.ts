import type { CodeComment } from '@visor/shared/code/comments';
import { commentRange } from '@visor/shared/code/review';

export type DiffLine = { old?: number; new?: number; text: string; hunk: number; raw: string };

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export const diffLines = (patch: string): DiffLine[] => {
  const lines: DiffLine[] = [];
  const at = { old: 0, new: 0 };
  const left = { old: 0, new: 0 };
  let hunk = 0;

  const take = (side: 'old' | 'new') => {
    left[side] -= 1;
    at[side] += 1;

    return at[side] - 1;
  };

  for (const line of patch.split('\n')) {
    const last = lines.at(-1);

    if (last && line.startsWith('\\')) {
      last.raw += `\n${line}`;
      continue;
    }

    if (left.old <= 0 && left.new <= 0) {
      const [, oldStart, oldCount = 1, newStart, newCount = 1] = HUNK.exec(line) ?? [];

      if (oldStart === undefined) continue;

      hunk += 1;
      Object.assign(at, { old: Number(oldStart), new: Number(newStart) });
      Object.assign(left, { old: Number(oldCount), new: Number(newCount) });
      continue;
    }

    const sign = line[0] ?? ' ';

    lines.push({
      ...(sign === '+' ? {} : { old: take('old') }),
      ...(sign === '-' ? {} : { new: take('new') }),
      text: line.slice(1),
      hunk,
      raw: line,
    });
  }

  return lines;
};

const endOf = ({ old = 0, new: line }: DiffLine) =>
  line === undefined
    ? ({ line: old, side: 'deletions' } as const)
    : ({ line, side: 'additions' } as const);

type Place = Pick<CodeComment, 'path' | 'commit'> & { scope: string };

export const commentOn = (
  picked: readonly DiffLine[],
  lines: readonly DiffLine[],
  { scope, path, commit }: Place,
): CodeComment | undefined => {
  const [first] = picked;
  const last = picked.at(-1);

  if (!first || !last) return undefined;

  const start = endOf(first);
  const end = endOf(last);

  const range = commentRange({
    start: start.line,
    side: start.side,
    end: end.line,
    endSide: end.side,
  });

  if (!range) return undefined;

  const quoted = lines.filter((line) => isWithin(line, range));

  if (quoted.length !== range.end - range.start + 1) return undefined;

  return {
    id: crypto.randomUUID(),
    scope,
    path,
    line: range.start,
    endLine: range.end,
    text: quoted.map(({ text }) => `${text}\n`).join(''),
    note: '',
    ...(range.side === 'old' ? { oldSide: scope } : {}),
    ...(commit ? { commit } : {}),
  };
};

export const linesId = ({ scope, commit, path, oldSide, line, endLine }: CodeComment) =>
  JSON.stringify([scope, commit, path, oldSide ? 'old' : 'new', line, endLine]);

type Range = NonNullable<ReturnType<typeof commentRange>>;

const isWithin = (line: DiffLine, { side, start, end }: Range) => {
  const number = line[side];

  return number !== undefined && number >= start && number <= end;
};

export const isCommented = (line: DiffLine, comments: readonly CodeComment[]) =>
  comments.some(({ line: start, endLine: end = start, oldSide }) =>
    isWithin(line, { side: oldSide ? 'old' : 'new', start, end }),
  );
