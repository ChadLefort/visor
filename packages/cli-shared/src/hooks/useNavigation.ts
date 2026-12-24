import { createPageStore } from '@visor/cli-shared/page/store';
import type { PageStore } from '@visor/cli-shared/page/store';
import { useCallback, useState } from 'react';

import type { View } from '../app/view';

export type StackEntry = {
  id: string;
  view: View;
  page: PageStore;
};

const entryOf = (view: View): StackEntry => ({
  id: crypto.randomUUID(),
  view,
  page: createPageStore(),
});

export const useNavigation = (initialView: View, opened?: View) => {
  const [first] = useState(() => entryOf(initialView));
  const [stack, setStack] = useState(() => (opened ? [first, entryOf(opened)] : [first]));

  const push = useCallback((view: View) => {
    setStack((prev) => [...prev, entryOf(view)]);
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const reset = useCallback((view: View) => setStack([entryOf(view)]), []);

  return { entry: stack.at(-1) ?? first, depth: stack.length, push, pop, reset };
};
