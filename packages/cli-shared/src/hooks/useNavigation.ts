import { restoreIndex } from '@visor/cli-shared/utils/navigation-restore';
import { useCallback, useState } from 'react';

import type { NavigationRestore } from '../types/common';
import type { View } from '../types/view';

type StackEntry = {
  view: View;
  restore: NavigationRestore;
};

export const useNavigation = (initialView: View = { name: 'main-menu' }) => {
  const [stack, setStack] = useState<StackEntry[]>([
    { view: initialView, restore: restoreIndex(0) },
  ]);

  const currentEntry = stack[stack.length - 1];
  const currentView = currentEntry.view;
  const viewStack = stack.map((e) => e.view);
  const restoredSelection = currentEntry.restore;

  const push = useCallback((view: View, restore: NavigationRestore = restoreIndex(0)) => {
    setStack((prev) => {
      const updated = [...prev];

      updated[updated.length - 1] = { ...updated[updated.length - 1], restore };

      return [...updated, { view, restore: restoreIndex(0) }];
    });
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const reset = useCallback(
    (view: View = initialView) => {
      setStack([{ view, restore: restoreIndex(0) }]);
    },
    [initialView],
  );

  return { currentView, viewStack, restoredSelection, push, pop, reset };
};
