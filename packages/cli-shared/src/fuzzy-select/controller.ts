import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { useInputLock } from '@visor/cli-shared/hooks/useInputLock';
import { useScrollNavigation } from '@visor/cli-shared/hooks/useScrollNavigation';
import { clampFocusIndex } from '@visor/cli-shared/navigation/menu-navigation';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { resolveRestoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import { useRef, useState } from 'react';

import { createFuzzySelectActions } from './actions';
import { useFuzzySelectKeyboard } from './keyboard';
import { useFuzzySelectSearch } from './search';

type UseFuzzySelectControllerProps = {
  items: SelectMenuItem[];
  onSelect: (value: string, restore?: NavigationRestore) => void;
  onBack?: () => void;
  initialRestore?: NavigationRestore;
};

export const useFuzzySelectController = ({
  items,
  onSelect,
  onBack,
  initialRestore,
}: UseFuzzySelectControllerProps) => {
  const [mode, setMode] = useState<'normal' | 'search'>('normal');
  const [query, setQuery] = useState('');

  const [requestedFocusIndex, setFocusIndex] = useState(() =>
    resolveRestoreIndex(items, initialRestore),
  );

  const lastKeyRef = useRef('');
  const lastGPressRef = useRef(0);

  useInputLock(mode === 'search');

  const { filtered, total, searchStatus } = useFuzzySelectSearch(items, query);
  const focusIndex = clampFocusIndex(requestedFocusIndex, total);

  const navigation = useScrollNavigation({ total, focusIndex, setFocusIndex });

  const { selectCurrent, clearQuery, backOrClear } = createFuzzySelectActions({
    total,
    query,
    filtered,
    focusIndex,
    setQuery,
    setFocusIndex,
    onSelect,
    onBack,
  });

  useFuzzySelectKeyboard({
    mode,
    setMode,
    ...navigation,
    selectCurrent,
    backOrClear,
    clearQuery,
    lastKeyRef,
    lastGPressRef,
  });

  return {
    query,
    setQuery,
    filtered,
    focusIndex,
    scrollboxRef: navigation.scrollboxRef,
    setItemRef: navigation.setItemRef,
    isSearching: mode === 'search',
    searchStatus,
  };
};
