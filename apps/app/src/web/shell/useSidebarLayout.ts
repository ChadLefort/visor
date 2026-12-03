import { morph } from '@visor/ui/controls/disclosure-motion';
import { useStore } from 'zustand';

import { layout, setFold } from '~/web/preferences/layout';

import { dockedSidebar } from './workspace-elements';

const fold = (collapsed: boolean) =>
  morph(dockedSidebar(), () => setFold('sidebarCollapsed', collapsed));

export const useSidebarLayout = () => {
  const collapsed = useStore(layout, (state) => state.sidebarCollapsed);

  return { collapsed, toggle: () => fold(!collapsed) };
};
