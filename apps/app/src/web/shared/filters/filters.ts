import type { ComponentType } from 'react';

/** One way to narrow a list, like "Failed" or "Drafts". */
export type FilterDef<T, Id extends string = string> = {
  id: Id;
  label: string;
  icon?: ComponentType<{ size?: number }>;
  /** Filters in one group widen each other, and separate groups narrow, like Working Jira tickets. */
  group?: string;
  test: (item: T) => boolean;
};

export type FilterOption<Id extends string = string> = Omit<FilterDef<never, Id>, 'test'> & {
  count: number;
};

export const countFilters = <T, Id extends string>(
  defs: readonly FilterDef<T, Id>[],
  items: readonly T[],
): FilterOption<Id>[] =>
  defs.map(({ test, ...def }) => ({ ...def, count: items.filter(test).length }));

/** The items matching any chosen filter in each group; unknown ones are ignored and none leaves all. */
export const applyFilter = <T, Id extends string>(
  defs: readonly FilterDef<T, Id>[],
  items: readonly T[],
  chosen: readonly string[],
) => {
  const ids = new Set(chosen);
  const selected = defs.filter(({ id }) => ids.has(id));
  const groups = [...new Set(selected.map(({ group }) => group))];

  return items.filter((item) =>
    groups.every((group) => selected.some((def) => def.group === group && def.test(item))),
  );
};

export const valueOptions = <T>(items: readonly T[], value: (item: T) => string) => {
  const counts = new Map<string, number>();

  for (const item of items) counts.set(value(item), (counts.get(value(item)) ?? 0) + 1);

  return [...counts]
    .map(([id, count]) => ({ id, label: id, count }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

export const includesText = (filter: string, ...values: (string | undefined)[]) =>
  values.some((value) => value?.toLowerCase().includes(filter.trim().toLowerCase()));
