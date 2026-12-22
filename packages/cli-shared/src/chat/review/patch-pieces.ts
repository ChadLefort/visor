import type { DiffLine } from './diff-lines';

export type PatchPiece = { start: number; end: number; patch: string };

const startOf = (lines: readonly DiffLine[], side: 'old' | 'new') => {
  const numbers = lines.flatMap((line) => line[side] ?? []);

  return `${numbers[0] ?? 0},${numbers.length}`;
};

const hunksOf = (lines: readonly DiffLine[]) =>
  [...new Set(lines.map(({ hunk }) => hunk))].map((id) => {
    const hunk = lines.filter((line) => line.hunk === id);

    return [
      `@@ -${startOf(hunk, 'old')} +${startOf(hunk, 'new')} @@`,
      ...hunk.map(({ raw }) => raw),
    ].join('\n');
  });

type PatchPiecesOptions = {
  path: string;
  patch: string;
  lines: readonly DiffLine[];
  after: readonly number[];
};

export const patchPieces = ({ path, patch, lines, after }: PatchPiecesOptions): PatchPiece[] => {
  const ends = [...new Set([...after.map((line) => line + 1), lines.length])];

  if (ends.length === 1) return [{ start: 0, end: lines.length, patch }];

  return ends.map((end, index) => {
    const start = ends[index - 1] ?? 0;
    const hunks = hunksOf(lines.slice(start, end));

    return { start, end, patch: [`--- ${path}`, `+++ ${path}`, ...hunks, ''].join('\n') };
  });
};
