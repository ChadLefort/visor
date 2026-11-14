import { TextAttributes } from '@opentui/core';
import { selectionColor, usePaneFocused } from '@visor/cli-shared/app/focus';
import { useMenuNavigation } from '@visor/cli-shared/hooks/useMenuNavigation';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { resolveRestoreIndex } from '@visor/cli-shared/utils/navigation-restore';

import type { NavigationRestore } from '../types/common';
import { getSelectMenuAction, runSelectMenuAction } from './select-menu-logic';

export type SelectMenuItem = {
  label: string;
  value: string;
  icon?: string;
  iconColor?: string;
  renderLabel?: (isFocused: boolean) => React.ReactNode;
};

type SelectMenuProps = {
  items: SelectMenuItem[];
  onSelect: (value: string, restore?: NavigationRestore) => void;
  /** h, q or escape. */
  onBack?: () => void;
  visibleCount?: number;
  initialRestore?: NavigationRestore;
};

const SelectMenuItemIcon = ({ item, isFocused }: { item: SelectMenuItem; isFocused: boolean }) => {
  const hex = useHex();

  if (!item.icon) return null;

  return (
    <text
      attributes={TextAttributes.BOLD}
      fg={isFocused ? hex.primary : (item.iconColor ?? hex.secondary)}
    >
      {item.icon}
    </text>
  );
};

const SelectMenuItemLabel = ({ item, lit }: { item: SelectMenuItem; lit: boolean }) => {
  const hex = useHex();

  return (
    <text attributes={TextAttributes.BOLD} fg={lit ? hex.primary : hex.secondary}>
      {item.label}
    </text>
  );
};

// The arrow marks the selection in either region; only where keys go is the row lit.
const SelectMenuRow = ({ item, isFocused }: { item: SelectMenuItem; isFocused: boolean }) => {
  const hex = useHex();

  const active = usePaneFocused();

  return (
    <box key={item.value} flexDirection="row" gap={2}>
      <text attributes={TextAttributes.BOLD} fg={selectionColor(hex, active)}>
        {isFocused ? icons.arrow : ' '}
      </text>
      <SelectMenuItemIcon item={item} isFocused={isFocused && active} />
      {item.renderLabel ? (
        item.renderLabel(isFocused)
      ) : (
        <SelectMenuItemLabel item={item} lit={isFocused && active} />
      )}
    </box>
  );
};

export const SelectMenu = ({
  items,
  onSelect,
  onBack,
  visibleCount = Infinity,
  initialRestore,
}: SelectMenuProps) => {
  const hex = useHex();

  const total = items.length;
  const initialFocusIndex = resolveRestoreIndex(items, initialRestore);

  const {
    focusIndex,
    visible,
    scrollStart,
    showScrollUp,
    showScrollDown,
    focusNext,
    focusPrev,
    handleJumpInput,
  } = useMenuNavigation({ total, visibleCount, initialFocusIndex });

  const visibleItems = items.slice(scrollStart, scrollStart + visible);

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    runSelectMenuAction(getSelectMenuAction(event.name), {
      key: event.name,
      shift: event.shift,
      focusIndex,
      total,
      itemValue: items[focusIndex]?.value,
      focusNext,
      focusPrev,
      onSelect,
      onBack,
      handleJumpInput,
    });
  });

  return (
    <box flexDirection="column">
      {showScrollUp && <text fg={hex.muted}> {`${icons.scrollUp} more`}</text>}
      {visibleItems.map((item, index) => (
        <SelectMenuRow
          key={item.value}
          item={item}
          isFocused={scrollStart + index === focusIndex}
        />
      ))}
      {showScrollDown && <text fg={hex.muted}> {`${icons.scrollDown} more`}</text>}
    </box>
  );
};
