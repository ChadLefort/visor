import { createContext, use } from 'react';

export type ExitOptions = {
  force?: boolean;
  run?: () => Promise<number>;
};

export type ExitFn = (options?: ExitOptions) => Promise<void>;

type Hold = { says: string; finish: () => Promise<unknown> };

type Exit = { exit: ExitFn; hold: (hold: Hold) => () => void };

export const holdableExit = (onExit: ExitFn, say: (text: string) => void): Exit => {
  const holds = new Set<Hold>();
  let leaving = false;

  return {
    exit: async (options) => {
      if (holds.size && !leaving) {
        leaving = true;

        const finishing = [...holds].map(({ says, finish }) => {
          say(says);

          return finish();
        });

        await Promise.allSettled(finishing);
      }

      await onExit(options);
    },
    hold: (hold) => {
      holds.add(hold);

      return () => {
        holds.delete(hold);
      };
    },
  };
};

const ExitContext = createContext<Exit>(
  holdableExit(
    async () => {
      process.exit(0);
    },
    () => {},
  ),
);

export const ExitProvider = ExitContext.Provider;

export const useExit = () => use(ExitContext).exit;

export const useHoldExit = () => use(ExitContext).hold;
