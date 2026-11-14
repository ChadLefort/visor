import { createContext, use } from 'react';

type Pane = {
  /** The columns the pane's view has beside the rail, or all of them inside the margin without it. */
  width: number;
  /** The rows it has below the title. */
  height: number;
};

const PaneContext = createContext<Pane>({ width: 80, height: 24 });

export const PaneProvider = PaneContext.Provider;

export const usePane = () => use(PaneContext);
