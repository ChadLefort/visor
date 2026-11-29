import { createContext, use } from 'react';

type Pane = {
  width: number;
  height: number;
};

const PaneContext = createContext<Pane>({ width: 80, height: 24 });

export const PaneProvider = PaneContext.Provider;

export const usePane = () => use(PaneContext);
