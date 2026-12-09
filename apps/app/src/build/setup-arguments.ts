import { parseArgs } from 'node:util';

import { shortNameOf } from '@visor/shared/sharing/network-names';

export const setupHelp = `Sets up Visor on this Mac or Linux machine. Safe to run again.

Usage: bun run setup [--service] [--hostname visor-NAME.local] [--no-start] [--no-voice]

  --service    Run the backend in the background: a systemd user service on Linux, a
               LaunchAgent on macOS. It shares over LAN HTTPS for a reverse proxy or phones.
  --hostname   The .local name sharing answers to, like visor-server.local. The service sets
               it each time it starts (default: the network name in Settings, Instances).
               Visor issues its certificate.
  --no-start   Install the service without starting it.
  --no-voice   Skip ffmpeg, Piper and whisper.cpp.
`;

export type SetupOptions = { service: boolean; start: boolean; voice: boolean; hostname?: string };

const SETUP_FLAGS = {
  help: { type: 'boolean', default: false },
  service: { type: 'boolean', default: false },
  'no-start': { type: 'boolean', default: false },
  'no-voice': { type: 'boolean', default: false },
  hostname: { type: 'string' },
} as const;

const readSetupFlags = (args: string[]) => {
  try {
    return parseArgs({ args, options: SETUP_FLAGS }).values;
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nUse --help.`, {
      cause: error,
    });
  }
};

export const parseSetupArguments = (args: string[]): SetupOptions | 'help' => {
  const flags = readSetupFlags(args);

  if (flags.help) return 'help';

  const { hostname } = flags;

  if (hostname !== undefined && !shortNameOf(hostname)) {
    throw new Error(`--hostname takes a visor-NAME.local name, not ${hostname}. Use --help.`);
  }

  return {
    service: flags.service,
    start: !flags['no-start'],
    voice: !flags['no-voice'],
    ...(hostname ? { hostname } : {}),
  };
};
