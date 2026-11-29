const EDIT = /^(\s*(?:e(?:dit)?|vs(?:plit)?|sp(?:lit)?)\s+)(.*)$/;

const commonStart = (first: string, second: string) => {
  let at = 0;

  while (at < first.length && first[at] === second[at]) at += 1;

  return first.slice(0, at);
};

export const completeEdit = (typed: string, files: readonly string[]) => {
  const [, command, partial = ''] = EDIT.exec(typed) ?? [];

  if (!command) return undefined;

  const [first, ...rest] = files.filter((path) => path.startsWith(partial));

  return first ? command + rest.reduce(commonStart, first) : typed;
};
