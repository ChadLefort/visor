import { useQuery } from '@tanstack/react-query';
import { AsyncResultView } from '@visor/cli-shared/components/AsyncResultView';
import { EmptyState } from '@visor/cli-shared/components/EmptyState';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { resultQuery } from '@visor/cli-shared/query-client';
import type { Result } from '@visor/cli-shared/result';

import type { NavigationRestore } from '../navigation/navigation-restore';

type AsyncFuzzySelectProps<T> = {
  fetcher: () => Promise<Result<T[]>>;
  queryKey: readonly unknown[];
  loadingLabel: string;
  emptyLabel: string;
  errorHint?: string;
  placeholder: string;
  onBack: () => void;
  initialRestore?: NavigationRestore;
  toItem: (item: T) => SelectMenuItem;
  onSelectItem: (item: T, restore?: NavigationRestore) => void;
};

export const AsyncFuzzySelect = <T,>({
  fetcher,
  queryKey,
  loadingLabel,
  emptyLabel,
  errorHint,
  placeholder,
  onBack,
  initialRestore,
  toItem,
  onSelectItem,
}: AsyncFuzzySelectProps<T>) => {
  const query = useQuery(resultQuery(queryKey, fetcher));

  return (
    <AsyncResultView
      query={query}
      loadingLabel={loadingLabel}
      errorHint={errorHint}
      onBack={onBack}
      renderData={(items) => {
        const itemEntries = items.map((item) => ({ item, selectItem: toItem(item) }));
        const selectItems = itemEntries.map((entry) => entry.selectItem);

        if (selectItems.length === 0) {
          return <EmptyState label={emptyLabel} onBack={onBack} />;
        }

        return (
          <FuzzySelect
            onBack={onBack}
            items={selectItems}
            onSelect={(value: string, restore?: NavigationRestore) => {
              const entry = itemEntries.find(({ selectItem }) => selectItem.value === value);

              if (entry) onSelectItem(entry.item, restore);
            }}
            placeholder={placeholder}
            initialRestore={initialRestore}
            hideArrow
          />
        );
      }}
    />
  );
};
