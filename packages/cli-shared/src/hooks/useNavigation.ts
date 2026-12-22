import { restoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { createPageStore } from '@visor/cli-shared/page/store';
import type { PageStore } from '@visor/cli-shared/page/store';
import { useCallback, useState } from 'react';

import type { View } from '../app/view';

type StackEntry = {
  view: View;
  restore: NavigationRestore;
  page: PageStore;
};

const entryOf = (view: View): StackEntry => ({
  view,
  restore: restoreIndex(0),
  page: createPageStore(),
});

export const useNavigation = (initialView: View = { name: 'main-menu' }) => {
  const [first] = useState(() => entryOf(initialView));
  const [stack, setStack] = useState([first]);
  const currentEntry = stack.at(-1) ?? first;
  const currentView = currentEntry.view;
  const viewStack = stack.map((e) => e.view);
  const restoredSelection = currentEntry.restore;

  const push = useCallback((view: View, restore: NavigationRestore = restoreIndex(0)) => {
    setStack((prev) => {
      const last = prev.at(-1);

      if (!last) {
        return [entryOf(view)];
      }

      return [...prev.slice(0, -1), { ...last, restore }, entryOf(view)];
    });
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const reset = useCallback(
    (view: View = initialView) => {
      setStack([entryOf(view)]);
    },
    [initialView],
  );

  return {
    currentView,
    viewStack,
    restoredSelection,
    page: currentEntry.page,
    push,
    pop,
    reset,
  };
};
