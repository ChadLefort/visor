import { dirname, isAbsolute, resolve } from 'node:path';

import { DEFAULT_MCP_TIER, McpClientNameSchema, McpTierSchema } from '@visor/shared/agent-mcp';
import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';
import { PortSchema } from '@visor/shared/network';

import { parseSharingOverrides, type SharingOptions } from '~/server/sharing/sharing-runtime';

import { strictArguments } from '../cli/arguments';

// The backend's arguments, which its CLI, its daemon and the login agent that starts it all read.

const BACKEND_COMMANDS = [
  'start',
  'status',
  'stop',
  'share',
  'unshare',
  'appearance',
  'instances',
  'usage',
  'mcp',
] as const;

type BackendCommand = (typeof BACKEND_COMMANDS)[number];

const isBackendCommand = (command: string | undefined): command is BackendCommand =>
  BACKEND_COMMANDS.some((known) => known === command);

const backendCommand = (command: string | undefined): BackendCommand => {
  if (!isBackendCommand(command)) {
    throw new Error(
      'Expected start, status, stop, share, unshare, appearance, instances, usage, or mcp. Use --help for accepted arguments.',
    );
  }

  return command;
};

const PATH_OPTIONS = { root: { type: 'string' }, resources: { type: 'string' } } as const;

const START_OPTIONS = { ...PATH_OPTIONS, share: { type: 'boolean' } } as const;

const APPEARANCE_OPTIONS = { ...PATH_OPTIONS, theme: { type: 'string' } } as const;

const SHARE_OPTIONS = {
  ...PATH_OPTIONS,
  address: { type: 'string' },
  hostname: { type: 'string' },
  certificate: { type: 'string' },
  key: { type: 'string' },
} as const;

const MCP_OPTIONS = {
  ...PATH_OPTIONS,
  tier: { type: 'string' },
  json: { type: 'boolean' },
} as const;

const MCP_USAGE =
  'Expected mcp token create NAME [--tier read|act|automation] [--json], mcp token list [--json], mcp token revoke NAME, or mcp status [--json]. Use --help for accepted arguments.';

// `mcp token <create|list|revoke> [NAME]` and `mcp status`, checked like every other command.
const mcpArguments = (rest: string[]) => {
  const { values, positionals } = strictArguments({
    args: rest,
    options: MCP_OPTIONS,
    invalid: MCP_USAGE,
    positionals: true,
  });

  const paths = { ...backendPaths(values), json: values.json === true };
  const [group, action, name, ...extra] = positionals;

  if (group === 'status' && action === undefined)
    return { ...paths, mcp: { action: 'status' } } as const;

  if (group !== 'token' || extra.length) throw new Error(MCP_USAGE);

  if (action === 'list' && name === undefined)
    return { ...paths, mcp: { action: 'list' } } as const;

  const named = McpClientNameSchema.safeParse(name);

  if (!named.success) throw new Error(MCP_USAGE);

  if (action === 'revoke')
    return { ...paths, mcp: { action: 'revoke', name: named.data } } as const;

  const tier = McpTierSchema.safeParse(values.tier ?? DEFAULT_MCP_TIER);

  if (action !== 'create' || !tier.success) throw new Error(MCP_USAGE);

  return { ...paths, mcp: { action: 'create', name: named.data, tier: tier.data } } as const;
};

const INVALID_OPTION = 'Unsupported or invalid backend option. Use --help for accepted arguments.';
const UNKNOWN_OPTION = 'Unsupported backend option. Use --help for accepted arguments.';

const backendPaths = ({ root, resources }: { root?: string; resources?: string }) => {
  if ([root, resources].some((path) => path !== undefined && !isAbsolute(path)))
    throw new Error('Backend paths must be absolute.');

  return { ...(root ? { root } : {}), ...(resources ? { resourcesPath: resources } : {}) };
};

const sharingOptions = (values: {
  address?: string;
  hostname?: string;
  certificate?: string;
  key?: string;
}) => {
  const sharing: Partial<SharingOptions> = {};

  if (values.address) sharing.address = values.address;

  if (values.hostname) sharing.hostname = values.hostname;

  if (values.certificate) sharing.certificateFile = values.certificate;

  if (values.key) sharing.privateKeyFile = values.key;

  return sharing;
};

export const parseBackendArguments = (args: string[]) => {
  if (args.length === 1 && args[0] === '--help') {
    return { help: true } as const;
  }

  const command = backendCommand(args[0]);
  const rest = args.slice(1);

  if (command === 'share') {
    const { values } = strictArguments({
      args: rest,
      options: SHARE_OPTIONS,
      invalid: INVALID_OPTION,
      unknown: UNKNOWN_OPTION,
    });

    const paths = backendPaths(values);
    const sharing = parseSharingOverrides(sharingOptions(values));

    return { help: false, command, ...paths, sharing } as const;
  }

  if (command === 'mcp') return { help: false, command, ...mcpArguments(rest) } as const;

  if (command === 'appearance') {
    const { values } = strictArguments({
      args: rest,
      options: APPEARANCE_OPTIONS,
      invalid: INVALID_OPTION,
      unknown: UNKNOWN_OPTION,
    });

    return {
      help: false,
      command,
      ...backendPaths(values),
      ...(values.theme ? { theme: values.theme } : {}),
    } as const;
  }

  const { values } = strictArguments({
    args: rest,
    options: command === 'start' ? START_OPTIONS : PATH_OPTIONS,
    invalid: INVALID_OPTION,
    unknown: UNKNOWN_OPTION,
  });

  const share = 'share' in values && values.share === true;

  return {
    help: false,
    command,
    ...backendPaths(values),
    ...(share ? { share: true } : {}),
  } as const;
};

const DAEMON_OPTIONS = { ...PATH_OPTIONS, port: { type: 'string' } } as const;

const daemonPort = (text: string | undefined) => {
  if (text === undefined) return {};

  const port = PortSchema.safeParse(/^\d{1,5}$/.test(text) ? Number(text) : Number.NaN);

  if (!port.success) throw new Error(INVALID_OPTION);

  return { port: port.data };
};

/**
 * The daemon's own arguments, which the login agent reads back from its command line. `--port`
 * gives a new profile its first port, which the installer's smoke run needs.
 */
export const parseDaemonArguments = (args: string[]) => {
  if (args.length === 1 && args[0] === '--help') {
    return { help: true } as const;
  }

  const { values } = strictArguments({
    args,
    options: DAEMON_OPTIONS,
    invalid: INVALID_OPTION,
    unknown: UNKNOWN_OPTION,
  });

  return { help: false, ...backendPaths(values), ...daemonPort(values.port) } as const;
};

// The app bundles this module into a shared chunk, so the entry script, not this file, tells
// whether it runs installed: the daemon and the CLI are the app's two backend entries.
export const installed = [DESKTOP_RUNTIME.daemon, DESKTOP_RUNTIME.cli].some((entry) =>
  Bun.main.endsWith(`/${entry}`),
);

export const defaultBackendResources = () =>
  installed ? resolve(dirname(Bun.main), '..') : resolve(import.meta.dir, '../../..', 'dist');
