import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { GitGraphRow, GitTarget } from '@visor/shared/git/git';
import { useState } from 'react';

import { graphQuery } from './git-api';
import type { GraphFilters } from './git-api';
import { variantFilters } from './graph-variant';
import type { GraphVariant } from './graph-variant';

export const useGraphSearch = (target: GitTarget, base: GraphFilters, variant: GraphVariant) => {
  const [text, setText] = useState('');
  const [query] = useDebouncedValue(text.trim(), { wait: 250 });
  const [step, setStep] = useState({ query, index: 0 });
  const filters = query ? { ...base, query } : base;
  const graph = useInfiniteQuery(graphQuery(target, variantFilters(filters, variant)));
  const found = graph.data?.pages[0]?.search ?? undefined;
  const index = step.query === query ? step.index : 0;
  const total = found?.matches.length ?? 0;

  return {
    text,
    setText,
    filters,
    searching: query !== '' && (graph.isPending || text.trim() !== query),
    total: found?.total ?? 0,
    index,
    jump: found?.matches[index],
    row: (id: string | undefined): GitGraphRow | undefined =>
      graph.data?.pages.flatMap((page) => page.rows).find((row) => row.id === id),
    move: (by: number) => {
      if (total) setStep({ query, index: (index + by + total) % total });
    },
  };
};

export type GraphSearchState = ReturnType<typeof useGraphSearch>;
