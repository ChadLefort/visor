import type { ListAction } from '@visor/cli-shared/navigation/list-keys';
import { restoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';

type SelectMenuActionOptions = {
  focusIndex: number;
  total: number;
  itemValue: string | undefined;
  focusNext: () => void;
  focusPrev: () => void;
  focusFirst: () => void;
  focusLast: () => void;
  onSelect: (value: string, restore?: NavigationRestore) => void;
  onBack?: () => void;
};

export const runSelectMenuAction = (
  action: ListAction | undefined,
  options: SelectMenuActionOptions,
) => {
  if (action === 'next') return options.focusNext();

  if (action === 'prev') return options.focusPrev();

  if (action === 'first') return options.focusFirst();

  if (action === 'last') return options.focusLast();

  if (action === 'back') return options.onBack?.();

  if (action === 'select' && options.total > 0 && options.itemValue) {
    return options.onSelect(options.itemValue, restoreIndex(options.focusIndex));
  }
};
