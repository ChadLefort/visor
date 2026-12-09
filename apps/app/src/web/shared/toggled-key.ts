import type { Key, Selection } from 'react-aria-components';

// oxlint-disable-next-line visor/comments -- React Aria returns the whole selection
/**
 * The key one press turned on or off in a multiple-selection list. React Aria hands back the whole
 * new selection, so it's told apart from what was chosen before.
 */
export const toggledKey = (keys: Selection, chosen: Iterable<Key>) => {
  if (keys === 'all') return undefined;

  const before = new Set(chosen);
  const added = [...keys].find((key) => !before.has(key));

  if (added !== undefined) return { key: String(added), on: true };

  const removed = [...before].find((key) => !keys.has(key));

  return removed === undefined ? undefined : { key: String(removed), on: false };
};
