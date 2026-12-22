import { createPageStore } from '@visor/cli-shared/page/store';
import type { PageStore } from '@visor/cli-shared/page/store';
import { useCallback, useState } from 'react';

import type { View } from '../app/view';

type StackEntry = {
  view: View;
  page: PageStore;
};

const entryOf = (view: View): StackEntry => ({ view, page: createPageStore() });

export const useNavigation = (initialView: View = { name: 'main-menu' }) => {
  const [first] = useState(() => entryOf(initialView));
  const [stack, setStack] = useState([first]);
  const currentEntry = stack.at(-1) ?? first;
  const currentView = currentEntry.view;
  const viewStack = stack.map((e) => e.view);

  const push = useCallback((view: View) => {
    setStack((prev) => [...prev, entryOf(view)]);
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
    page: currentEntry.page,
    push,
    pop,
    reset,
  };
};
