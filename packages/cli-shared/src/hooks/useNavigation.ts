import { restoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { useCallback, useState } from 'react';

import type { View } from '../app/view';

type StackEntry = {
  view: View;
  restore: NavigationRestore;
};

export const useNavigation = (initialView: View = { name: 'main-menu' }) => {
  const [stack, setStack] = useState<StackEntry[]>([
    { view: initialView, restore: restoreIndex(0) },
  ]);

  const currentEntry = stack.at(-1) ?? { view: initialView, restore: restoreIndex(0) };
  const currentView = currentEntry.view;
  const viewStack = stack.map((e) => e.view);
  const restoredSelection = currentEntry.restore;

  const push = useCallback((view: View, restore: NavigationRestore = restoreIndex(0)) => {
    setStack((prev) => {
      const last = prev.at(-1);

      if (!last) {
        return [{ view, restore: restoreIndex(0) }];
      }

      return [...prev.slice(0, -1), { ...last, restore }, { view, restore: restoreIndex(0) }];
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
