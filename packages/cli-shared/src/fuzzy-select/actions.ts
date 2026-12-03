import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { restoreValue } from '@visor/cli-shared/navigation/navigation-restore';

type CreateFuzzySelectActionsOptions = {
  total: number;
  query: string;
  filtered: SelectMenuItem[];
  focusIndex: number;
  setQuery: (value: string) => void;
  setFocusIndex: (value: number) => void;
  onSelect: (value: string, restore?: NavigationRestore) => void;
  onBack?: () => void;
};

export const createFuzzySelectActions = ({
  total,
  query,
  filtered,
  focusIndex,
  setQuery,
  setFocusIndex,
  onSelect,
  onBack,
}: CreateFuzzySelectActionsOptions) => {
  const clearQuery = () => {
    setQuery('');
    setFocusIndex(0);
  };

  return {
    clearQuery,
    selectCurrent: () => {
      if (total === 0) return;

      onSelect(filtered[focusIndex].value, restoreValue(filtered[focusIndex].value));
    },
    backOrClear: () => {
      if (query) {
        clearQuery();

        return;
      }

      onBack?.();
    },
  };
};
