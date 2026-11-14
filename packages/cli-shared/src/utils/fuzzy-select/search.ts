import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { useMemo } from 'react';

import { fuzzyMatch } from './logic';

export const useFuzzySelectSearch = (items: SelectMenuItem[], query: string) => {
  const filtered = useMemo(() => {
    if (!query) return items;

    return items.filter((item) => fuzzyMatch(query, item.label));
  }, [items, query]);

  return {
    filtered,
    total: filtered.length,
    searchStatus: query ? `${filtered.length}/${items.length}` : '',
  };
};
