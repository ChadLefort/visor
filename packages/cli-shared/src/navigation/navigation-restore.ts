export type NavigationRestore =
  | {
      kind: 'index';
      index: number;
    }
  | {
      kind: 'value';
      value: string;
    };

type RestoreItem = {
  value: string;
};

export const restoreIndex = (index: number): NavigationRestore => ({
  kind: 'index',
  index,
});

export const restoreValue = (value: string): NavigationRestore => ({
  kind: 'value',
  value,
});

export const resolveRestoreIndex = <T extends RestoreItem>(
  items: T[],
  restore?: NavigationRestore,
): number => {
  if (items.length === 0 || !restore) return 0;

  if (restore.kind === 'index') {
    return Math.max(0, Math.min(restore.index, items.length - 1));
  }

  const index = items.findIndex((item) => item.value === restore.value);

  return index === -1 ? 0 : index;
};
