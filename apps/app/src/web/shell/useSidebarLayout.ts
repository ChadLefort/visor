import { useStore } from 'zustand';

import { layout, setFold } from '@/web/preferences/layout';

export const useSidebarLayout = () => {
  const collapsed = useStore(layout, (state) => state.sidebarCollapsed);

  return { collapsed, toggle: () => setFold('sidebarCollapsed', !collapsed) };
};
