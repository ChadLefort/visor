import { resize } from '@visor/ui/disclosure-motion';
import { useStore } from 'zustand';

import { layout, setFold } from '@/web/preferences/layout';

const panel = () =>
  typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLElement>('.app-shell > .desktop-ticket-sidebar');

// The docked sidebar folds, its width moving from where it was to where the fold leaves it.
const fold = (collapsed: boolean) => {
  const element = panel();
  const from = element?.getBoundingClientRect().width;

  setFold('sidebarCollapsed', collapsed);

  if (!element || from === undefined) return;

  requestAnimationFrame(() =>
    resize(element, 'width', `${from}px`, `${element.getBoundingClientRect().width}px`),
  );
};

export const useSidebarLayout = () => {
  const collapsed = useStore(layout, (state) => state.sidebarCollapsed);

  return { collapsed, toggle: () => fold(!collapsed) };
};
