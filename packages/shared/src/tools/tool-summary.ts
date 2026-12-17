const TRAILER = /^(?:command exited with code \d+|\[.*\]|<\/?harness>)$/i;
const LEVEL = /^\[(?:error|warning|info)\]\s+/i;

export const failureLine = (text: string) =>
  text
    .slice(-2000)
    .split('\n')
    .map((line) => line.trim())
    .findLast((line) => line && !TRAILER.test(line))
    ?.replace(LEVEL, '') ?? 'Failed';

type LineChange = { before: string; after: string };

const countChange = ({ before, after }: LineChange) => {
  const removed = before.split('\n');
  const added = after.split('\n');
  let start = 0;
  let end = 0;

  while (start < removed.length && start < added.length && removed[start] === added[start]) start++;

  while (
    end < removed.length - start &&
    end < added.length - start &&
    removed.at(-1 - end) === added.at(-1 - end)
  ) {
    end++;
  }

  return { added: added.length - start - end, removed: removed.length - start - end };
};

export const editStats = (changes: LineChange[]) => {
  const counts = changes.map(countChange);

  return {
    added: counts.reduce((total, count) => total + count.added, 0),
    removed: counts.reduce((total, count) => total + count.removed, 0),
  };
};
