import { TextAttributes } from '@opentui/core';
import { useQuery } from '@tanstack/react-query';
import { AsyncResultView } from '@visor/cli-shared/components/AsyncResultView';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { resultQuery } from '@visor/cli-shared/query-client';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Result } from '@visor/cli-shared/types/result';

import type { NavigationRestore } from '../types/common';

const AsyncFuzzySelectEmpty = ({ label, onBack }: { label: string; onBack: () => void }) => {
  const hex = useHex();

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (event.name === 'h' || event.name === 'escape' || event.name === 'q') onBack();
  });

  return (
    <box flexDirection="column" gap={1}>
      <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
        {label}
      </text>
      <KeyHint hints={[{ key: 'h/q', label: 'Back' }]} />
    </box>
  );
};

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
          return <AsyncFuzzySelectEmpty label={emptyLabel} onBack={onBack} />;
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
