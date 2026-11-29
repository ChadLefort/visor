export const parseWebLaunchOptions = (args: string[]) => {
  if (args.length === 1 && args[0] === '--help') return { help: true, open: false };

  if (args.length > 1 || (args.length === 1 && !['--open', '--no-open'].includes(args[0] ?? ''))) {
    throw new Error('Use --open, --no-open or --help. Configure the listener in Visor Settings.');
  }

  return { help: false, open: args[0] === '--open' };
};

export const webLaunchHelp = (mode: 'dev' | 'start') =>
  `Usage: bun run ${mode} [--open | --no-open | --help]\n\nNo browser opens by default.\n--open     Open once after the configured listener is ready; verified Mac sign-in skips the password.\n--no-open  Do not open a browser or issue a private browser claim.\nA normal URL requires a valid session or password; reload never creates a launch claim.`;
