import { type FileDiffMetadata, type SelectedLineRange } from '@pierre/diffs';

export const MAX_REVIEW_LINES = 100;

export const commentRange = (range: SelectedLineRange) => {
  if (range.endSide !== undefined && range.endSide !== range.side) return undefined;

  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);

  if (start < 1 || end - start >= MAX_REVIEW_LINES) return undefined;

  return { side: range.side === 'deletions' ? ('old' as const) : ('new' as const), start, end };
};

export const diffLineText = (file: FileDiffMetadata, side: 'old' | 'new', line: number) => {
  const hunk = file.hunks.find((item) => {
    const start = side === 'old' ? item.deletionStart : item.additionStart;
    const count = side === 'old' ? item.deletionCount : item.additionCount;

    return line >= start && line < start + count;
  });

  if (!hunk) return undefined;

  const start = side === 'old' ? hunk.deletionStart : hunk.additionStart;
  const index = (side === 'old' ? hunk.deletionLineIndex : hunk.additionLineIndex) + line - start;

  return (side === 'old' ? file.deletionLines : file.additionLines)[index];
};

export const excerptFor = (
  file: FileDiffMetadata,
  side: 'old' | 'new',
  start: number,
  end: number,
) => {
  let excerpt = '';

  for (let line = start; line <= end; line += 1) {
    const text = diffLineText(file, side, line);

    if (text === undefined) return undefined;

    excerpt += text;
  }

  return excerpt;
};
