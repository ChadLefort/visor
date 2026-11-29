import { useId } from 'react';
import { useStore } from 'zustand';

import { layout, setFold } from './layout';
import type { LayoutFold } from './layout';

export const useSectionFold = (fold: LayoutFold) => {
  const collapsed = useStore(layout, (state) => state[fold]);
  const listId = useId();

  return { collapsed, listId, onToggle: () => setFold(fold, !collapsed) };
};
