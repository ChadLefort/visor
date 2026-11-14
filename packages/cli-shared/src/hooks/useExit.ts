import { createContext, use } from 'react';

export type ExitOptions = {
  force?: boolean;
};

export type ExitFn = (options?: ExitOptions) => Promise<void>;

const ExitContext = createContext<ExitFn>(async () => {
  process.exit(0);
});

export const ExitProvider = ExitContext.Provider;

export const useExit = () => use(ExitContext);
