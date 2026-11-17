import { SPLIT_LINE_LIMIT, type SplitLine, SplitLinesSchema } from '@visor/shared/orchestration';

/**
 * The key of a line's choice that keeps its default, this folder or this instance. A folder is a
 * path and an instance an address, so neither can be it.
 */
export const HERE = 'here';

// The server's ids come from the title the same way; any id it takes is checked again there.
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 34)
    .replace(/-+$/, '') || 'part';

/** An id for a new line from its title, which no line and no earlier run of the split has. */
const newLineId = (title: string, taken: readonly string[]) => {
  const base = slug(title);
  let id = base;

  for (let count = 2; taken.includes(id); count++) id = `${base}-${count}`;

  return id;
};

export const canAddLine = (lines: readonly SplitLine[]) => lines.length < SPLIT_LINE_LIMIT;

export const canRemoveLine = (lines: readonly SplitLine[]) => lines.length > 1;

/** The lines with one more at the end, unless the split is already as long as it gets. */
export const addLine = (
  lines: readonly SplitLine[],
  { title, brief }: Pick<SplitLine, 'title' | 'brief'>,
  used: readonly string[],
): SplitLine[] => {
  if (!canAddLine(lines)) return [...lines];

  const id = newLineId(title, [...used, ...lines.map((line) => line.id)]);

  return [...lines, { id, title, brief }];
};

/** The lines without one, but never none. */
export const removeLine = (lines: readonly SplitLine[], id: string): SplitLine[] =>
  canRemoveLine(lines) ? lines.filter((line) => line.id !== id) : [...lines];

/**
 * One line changed. A field set to undefined goes back to what it was unset, this conversation's
 * project, its project's workflow or its model, and leaves the request as JSON drops it.
 */
export const changeLine = (
  lines: readonly SplitLine[],
  id: string,
  change: Partial<Omit<SplitLine, 'id'>>,
): SplitLine[] => lines.map((line) => (line.id === id ? { ...line, ...change } : line));

/** What's wrong with the lines before they go to the server, in its own words. */
export const linesProblem = (lines: readonly SplitLine[]) => {
  const parsed = SplitLinesSchema.safeParse(lines);

  return parsed.success ? undefined : parsed.error.issues[0]?.message;
};
