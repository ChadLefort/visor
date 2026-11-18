import { morph } from '@visor/ui/disclosure-motion';
import { useStore } from 'zustand';

import { layout, setFold } from '@/web/preferences/layout';

const panel = () =>
  typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLElement>('.app-shell > .desktop-ticket-sidebar');

// The docked sidebar folds, its width moving from where it was to where the fold leaves it.
const fold = (collapsed: boolean) => morph(panel(), () => setFold('sidebarCollapsed', collapsed));

export const useSidebarLayout = () => {
  const collapsed = useStore(layout, (state) => state.sidebarCollapsed);

  return { collapsed, toggle: () => fold(!collapsed) };
};
