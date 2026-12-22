import type { FileDiffMetadata } from '@pierre/diffs';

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
