/** A file's patch cut into one patch per hunk, each with the file's header. */
export const hunkPatches = (patch: string) => {
  const lines = patch.split('\n');
  const first = lines.findIndex((line) => line.startsWith('@@'));

  if (first < 0) return [];

  const header = lines.slice(0, first);
  const hunks: string[][] = [];

  for (const line of lines.slice(first)) {
    if (line.startsWith('@@')) hunks.push([]);

    hunks.at(-1)?.push(line);
  }

  return hunks.map((hunk) => [...header, ...hunk].join('\n'));
};
