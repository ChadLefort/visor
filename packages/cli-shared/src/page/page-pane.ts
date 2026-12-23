import { createContext, use } from 'react';

export type PagePane = 'list' | 'item';

type ShownPane = { pane: PagePane; focused: boolean; beside: boolean };

const PagePaneContext = createContext<ShownPane>({
  pane: 'item',
  focused: true,
  beside: true,
});

export const PagePaneProvider = PagePaneContext.Provider;

export const usePagePane = () => use(PagePaneContext);
