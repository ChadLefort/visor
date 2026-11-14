import type { BoxRenderable } from '@opentui/core';
import { selectionColor, usePaneFocused } from '@visor/cli-shared/app/focus';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { SelectMenuItem } from './SelectMenu';

type FuzzySelectRowProps = {
  item: SelectMenuItem;
  index: number;
  isFocused: boolean;
  hideArrow?: boolean;
  setItemRef: (index: number, el: BoxRenderable | null) => void;
};

type RowProps = FuzzySelectRowProps & { lit: boolean };

const getRowArrow = (isFocused: boolean) => (isFocused ? `${icons.arrow} ` : '  ');

const FuzzySelectArrow = ({
  hideArrow,
  isFocused,
}: {
  hideArrow?: boolean;
  isFocused: boolean;
}) => {
  const hex = useHex();

  const active = usePaneFocused();

  if (hideArrow) return null;

  return <text fg={selectionColor(hex, active)}>{getRowArrow(isFocused)}</text>;
};

const FuzzySelectIcon = ({ item, isFocused }: { item: SelectMenuItem; isFocused: boolean }) => {
  const hex = useHex();

  if (!item.icon) return null;

  return <text fg={isFocused ? hex.primary : (item.iconColor ?? hex.secondary)}>{item.icon}</text>;
};

// A custom label gets the selection itself; its card or text picks the accent from the focus.
const FuzzySelectCustomRow = ({ item, index, isFocused, hideArrow, setItemRef }: RowProps) => (
  <box key={item.value} ref={(el) => setItemRef(index, el)} flexDirection="row">
    <FuzzySelectArrow hideArrow={hideArrow} isFocused={isFocused} />
    {item.renderLabel?.(isFocused)}
  </box>
);

const FuzzySelectDefaultRow = ({
  item,
  index,
  isFocused,
  lit,
  hideArrow,
  setItemRef,
}: RowProps) => {
  const hex = useHex();

  return (
    <box key={item.value} ref={(el) => setItemRef(index, el)} flexDirection="row" gap={2}>
      <FuzzySelectArrow hideArrow={hideArrow} isFocused={isFocused} />
      <FuzzySelectIcon item={item} isFocused={lit} />
      <text fg={lit ? hex.primary : hex.secondary}>{item.label}</text>
    </box>
  );
};

// The arrow marks the selection in either region; only where keys go is the row lit.
export const FuzzySelectRow = (props: FuzzySelectRowProps) => {
  const active = usePaneFocused();
  const lit = props.isFocused && active;

  return props.item.renderLabel ? (
    <FuzzySelectCustomRow {...props} lit={lit} />
  ) : (
    <FuzzySelectDefaultRow {...props} lit={lit} />
  );
};
