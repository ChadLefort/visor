export const createSending = () => {
  const runs: string[] = [];

  return {
    has: (run: string) => runs.includes(run),
    during: async (run: string, send: () => Promise<void>) => {
      runs.push(run);

      try {
        await send();
      } finally {
        runs.splice(runs.indexOf(run), 1);
      }
    },
  };
};

export type Sending = ReturnType<typeof createSending>;
