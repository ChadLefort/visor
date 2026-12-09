import type { ComponentType } from 'react';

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

export const shownChips = <Id extends string>(
  options: readonly FilterOption<Id>[],
  total: number,
  value: readonly string[],
) => {
  const chosen = new Set(value);

  const shown = options.filter(
    (option) => chosen.has(option.id) || (option.count > 0 && option.count < total),
  );

  return shown.length || value.length ? shown : undefined;
};

export const showsSelect = (options: readonly unknown[], value: readonly string[]) =>
  options.length > 1 || value.length > 0;

export const valueOptions = <T>(items: readonly T[], value: (item: T) => string) => {
  const counts = new Map<string, number>();

  for (const item of items) counts.set(value(item), (counts.get(value(item)) ?? 0) + 1);

  return [...counts]
    .map(([id, count]) => ({ id, label: id, count }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

export const includesText = (filter: string, ...values: (string | undefined)[]) =>
  values.some((value) => value?.toLowerCase().includes(filter.trim().toLowerCase()));
