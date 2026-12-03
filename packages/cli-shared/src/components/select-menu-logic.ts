import { restoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';

export type SelectMenuAction = 'next' | 'prev' | 'select' | 'back' | 'jump' | null;

type SelectMenuActionOptions = {
  key: string;
  shift: boolean;
  focusIndex: number;
  total: number;
  itemValue: string | undefined;
  focusNext: () => void;
  focusPrev: () => void;
  onSelect: (value: string, restore?: NavigationRestore) => void;
  onBack?: () => void;
  handleJumpInput: (key: string, shift: boolean) => void;
};

const selectMenuActions: Record<string, Exclude<SelectMenuAction, null>> = {
  j: 'next',
  down: 'next',
  k: 'prev',
  up: 'prev',
  l: 'select',
  return: 'select',
  h: 'back',
  escape: 'back',
  q: 'back',
};

export const getSelectMenuAction = (key: string): SelectMenuAction =>
  selectMenuActions[key] ?? 'jump';

export const runSelectMenuAction = (action: SelectMenuAction, options: SelectMenuActionOptions) => {
  if (action === 'next') return options.focusNext();

  if (action === 'prev') return options.focusPrev();

  if (action === 'back') return options.onBack?.();

  if (action === 'jump') return options.handleJumpInput(options.key, options.shift);

  if (action === 'select' && options.total > 0 && options.itemValue) {
    return options.onSelect(options.itemValue, restoreIndex(options.focusIndex));
  }
};
