import type { Selection } from 'react-aria-components';

export const mergePicked = <Item, Value>(
  keys: Selection,
  selected: readonly Value[],
  shown: readonly Item[],
  options: {
    key: (item: Item) => string;
    value: (item: Item) => Value;
    same: (value: Value) => string;
  },
): Value[] => {
  const picked = new Set(keys === 'all' ? shown.map(options.key) : [...keys].map(String));
  const listed = new Set(shown.map((item) => options.same(options.value(item))));

  return [
    ...selected.filter((value) => !listed.has(options.same(value))),
    ...shown.filter((item) => picked.has(options.key(item))).map(options.value),
  ];
};
