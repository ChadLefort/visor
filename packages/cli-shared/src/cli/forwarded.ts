type Forwarded = { description: string; run: (args: string[]) => Promise<number> };

const durableCli = async (args: string[]) =>
  (await import('@visor/cli-shared/cli/durable-cli')).runDurableCli(args);

/** Commands visor hands to another program with their arguments untouched, so its own parser never reads them. */
export const FORWARDED_COMMANDS: Record<string, Forwarded> = {
  durable: {
    description: "The Visor backend's own commands: start, stop, status, share, instances and more",
    run: (args) => durableCli(args),
  },
  auth: {
    description: 'Check or recover sign-in: password, two-factor, passkeys and single sign-on',
    run: (args) => durableCli(['auth', ...args]),
  },
  mcp: {
    description: "Connect other agent harnesses to Visor's tools and manage their tokens",
    run: async (args) => (await import('@visor/cli-shared/features/mcp/cli')).runMcp(args),
  },
};

export const forwardedCommand = (name: string) =>
  Object.hasOwn(FORWARDED_COMMANDS, name) ? FORWARDED_COMMANDS[name] : undefined;
