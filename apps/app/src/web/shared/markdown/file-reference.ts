/** Where a file sits in the conversation's project, if it's in the project at all. */
export const projectFile = (folder: string, path: string) => {
  const root = `${folder.replace(/\/+$/, '')}/`;
  const relative = path.startsWith(root) ? path.slice(root.length) : path.replace(/^\.\//, '');

  if (!relative || /^[/~]/.test(relative) || relative.split('/').includes('..')) return undefined;

  return relative;
};

// `src/app.ts`, `app.ts:12`, `src/app.ts:4-6` or `app.ts:4:2`.
export const REFERENCE = /^([\w@./+-]*(?:\.\w+|\/[\w.+-]+))(?::(\d+)(?:[-:]\d+)?)?$/;

/** The project file some inline code names, if it names exactly one, and the line it points at. */
export const resolveReference = (folder: string, files: { path: string }[], text: string) => {
  const match = REFERENCE.exec(text);
  const path = match?.[1] && projectFile(folder, match[1]);

  if (!match || !path) return undefined;

  const suffix = `/${path}`;
  const named = files.filter((file) => file.path === path || file.path.endsWith(suffix));
  const file = named.find((candidate) => candidate.path === path) ?? named[0];

  if (!file || (named.length > 1 && file.path !== path)) return undefined;

  return { file: file.path, line: match[2] ? Number(match[2]) : undefined };
};
