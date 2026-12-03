import { SPLIT_LINE_LIMIT, SplitLinesSchema } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';

// The server's ids come from the title the same way; any id it takes is checked again there.
const slug = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 34)
    .replace(/-+$/, '') || 'part';

const newLineId = (title: string, taken: readonly string[]) => {
  const base = slug(title);
  let id = base;

  for (let count = 2; taken.includes(id); count++) id = `${base}-${count}`;

  return id;
};

export const canAddLine = (lines: readonly SplitLine[]) => lines.length < SPLIT_LINE_LIMIT;

export const canRemoveLine = (lines: readonly SplitLine[]) => lines.length > 1;

export const addLine = (
  lines: readonly SplitLine[],
  { title, brief }: Pick<SplitLine, 'title' | 'brief'>,
  used: readonly string[],
): SplitLine[] => {
  if (!canAddLine(lines)) return [...lines];

  const id = newLineId(title, [...used, ...lines.map((line) => line.id)]);

  return [...lines, { id, title, brief }];
};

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

export const linesProblem = (lines: readonly SplitLine[]) => {
  const parsed = SplitLinesSchema.safeParse(lines);

  return parsed.success ? undefined : parsed.error.issues[0]?.message;
};
