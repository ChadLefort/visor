import { morph } from '@visor/ui/disclosure-motion';
import { useStore } from 'zustand';

import { layout, setFold } from '@/web/preferences/layout';

import { dockedSidebar } from './workspace-elements';

// The docked sidebar folds, its width moving from where it was to where the fold leaves it.
const fold = (collapsed: boolean) =>
  morph(dockedSidebar(), () => setFold('sidebarCollapsed', collapsed));

export const useSidebarLayout = () => {
  const collapsed = useStore(layout, (state) => state.sidebarCollapsed);

  return { collapsed, toggle: () => fold(!collapsed) };
};
