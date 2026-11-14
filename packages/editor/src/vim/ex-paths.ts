const EDIT = /^(\s*(?:e(?:dit)?|vs(?:plit)?|sp(?:lit)?)\s+)(.*)$/;

const commonStart = (first: string, second: string) => {
  let at = 0;

  while (at < first.length && first[at] === second[at]) at += 1;

  return first.slice(0, at);
};

/**
 * What Tab makes of `:e partial`, or `:vs` and `:sp`'s, as a shell does: as much of the path as the
 * listed files agree on. Nothing if it isn't one of them, so Tab does what it does anywhere else.
 */
export const completeEdit = (typed: string, files: readonly string[]) => {
  const [, command, partial = ''] = EDIT.exec(typed) ?? [];

  if (!command) return undefined;

  const [first, ...rest] = files.filter((path) => path.startsWith(partial));

  return first ? command + rest.reduce(commonStart, first) : typed;
};
