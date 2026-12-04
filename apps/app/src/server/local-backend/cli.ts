import { access } from 'node:fs/promises';
import { join } from 'node:path';

import { DESKTOP_RUNTIME, PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { docsUrl } from '@visor/shared/site';
import { DEFAULT_MCP_TIER, MCP_TIER_INFO } from '@visor/shared/tools/agent-mcp';
import { MCP_TIERS } from '@visor/shared/tools/tool-catalog';

import { sharedProfilePaths } from '~/server/database/profile-paths';
import { formatInstancesReport } from '~/server/instances/check-report';
import { reportCommandFailure } from '~/server/logging/logging';
import { discoverLanAddress } from '~/server/sharing/lan-address';
import { certificateHostname, sharingTlsFiles } from '~/server/sharing/rules';
import type { SharingOptions, SharingStatus } from '~/server/sharing/sharing-runtime';

import { defaultBackendResources, installed, parseBackendArguments } from './arguments';
import { connectBackend } from './control';
import type { BackendClient } from './control';
import { ensureBackend } from './launch';
import { runMcpCommand } from './mcp-cli';
import { BackendStartupRefusalError } from './startup-error';

const INSTANCES_DOCS_URL = docsUrl('settings/instances/');

const backendHelp = `Visor backend

Usage: backend-cli start [--share] [--root PATH] [--resources PATH]
       backend-cli <status|stop|unshare> [--root PATH] [--resources PATH]
       backend-cli share [--address IP] [--certificate FILE] [--key FILE]
                         [--hostname NAME] [--root PATH] [--resources PATH]
       backend-cli appearance [--theme ID] [--root PATH] [--resources PATH]
       backend-cli instances [--root PATH] [--resources PATH]
       backend-cli usage [--root PATH] [--resources PATH]
       backend-cli mcp token create NAME [--tier read|act|automation] [--json]
       backend-cli mcp token list [--json]
       backend-cli mcp token revoke NAME
       backend-cli mcp status [--json]
       backend-cli backups
       backend-cli restore NAME
       backend-cli auth <status|reset-password|reset-2fa|clear-passkeys|disable-oidc|unlock|recover> [--root PATH]
       backend-cli --help

  start       Join the verified backend, or start a detached backend.
  --share     Enable LAN sharing after start; keep an already advertised URL.
  status      Report the verified backend, without starting it.
  stop        Ask the verified backend to drain and stop. Never kills a PID.
  share       Enable temporary LAN HTTPS on an existing verified backend.
  unshare     Disable LAN sharing without stopping the private backend.
              Requires a configured owner password.
              Default address: active default-route interface IPv4.
              Default hostname: the network name in Settings, Instances.
              Uses <root>/credentials/tls/visor.pem and visor-key.pem when present,
              or --certificate FILE --key FILE (absolute paths); otherwise the
              certificate Visor issues from its own certificate authority.
              Sharing stays on across restarts until turned off in Settings.
  appearance  Print the owner's appearance as JSON, from the verified backend.
  --theme     Choose that theme first, as Settings, Appearance does.
  instances   Check this instance and each linked one from the running backend:
              address, whether it answers, what its certificate checks out
              against, whether it takes a signed call, its build and sharing,
              and the Visors nearby. Changes nothing and prints no secrets.
  usage       Print each signed-in account's usage as JSON, as the Usage page reads
              it, from the verified backend. Changes nothing.
  mcp token   Manage the MCP clients that may use Visor's tools, as Settings, Tools,
              skills and MCP does. create prints the client's token once: Visor keeps
              only its hash. --tier sets what it may call, ${DEFAULT_MCP_TIER} unless given:
${MCP_TIERS.map((tier) => `                ${tier.padEnd(11)}${MCP_TIER_INFO[tier].description}`).join('\n')}
              revoke stops a client's token at once. --json prints one line of JSON.
  mcp status  Say where the MCP endpoint is, whether it answers, and which clients
              the owner let in.
  backups     List backups in ~/.visor-backups without starting the backend.
  restore     Restore a backup while the backend is stopped.
  --root      Absolute private profile directory (default: ~/.config/visor).
  --resources Absolute application resources directory (default: dist in source,
              or the installed application resources for the bundled CLI).

Closing the native window leaves the backend running. Options select paths only.
`;

class BackendCliError extends Error {}

type ShareOptions = Pick<CliDependencies, 'discoverAddress' | 'checkFile'> & {
  root: string;
  overrides?: Partial<SharingOptions>;
  keepAdvertised?: boolean;
};

export const shareBackend = async (
  client: BackendClient,
  { root, overrides = {}, keepAdvertised = false, discoverAddress, checkFile }: ShareOptions,
): Promise<SharingStatus> => {
  if (keepAdvertised) {
    const current = await client.sharingStatus();

    if (current.state === 'advertising') return current;
  }

  const tls = sharingTlsFiles(root);
  const certificateFile = overrides.certificateFile ?? tls.certificate;
  const privateKeyFile = overrides.privateKeyFile ?? tls.privateKey;
  const given = overrides.certificateFile !== undefined || overrides.privateKeyFile !== undefined;

  // Without the owner's own files, the backend shares with the certificate Visor issues itself.
  const files = await Promise.all(
    [certificateFile, privateKeyFile].map((path) => (checkFile ?? access)(path)),
  ).then(
    () => true,
    () => false,
  );

  if (given && !files) {
    throw new BackendCliError(
      `Supply readable TLS certificate and key files, or leave out --certificate and --key to use the certificate Visor makes. See ${INSTANCES_DOCS_URL}.`,
    );
  }

  let address = overrides.address;

  if (!address) {
    try {
      address = await (discoverAddress ?? discoverLanAddress)();
    } catch (error) {
      const reason = error instanceof Error ? error.message.trim() : '';

      throw new BackendCliError(
        reason.includes('share --address')
          ? reason
          : `Cannot discover the active LAN IPv4 address${reason ? ` (${reason})` : ''}. Use share --address IP.`,
      );
    }
  }

  const hostname =
    overrides.hostname ?? (files ? await certificateHostname(certificateFile) : undefined);

  return client.share(
    {
      ...overrides,
      ...(hostname ? { hostname } : {}),
      address,
      ...(files ? { certificateFile, privateKeyFile } : {}),
    },
    keepAdvertised,
  );
};

type CliDependencies = {
  ensure?: typeof ensureBackend;
  connect?: typeof connectBackend;
  discoverAddress?: typeof discoverLanAddress;
  checkFile?: (path: string) => Promise<void>;
  log?: (message: string) => void;
};

type ParsedBackendCommand = Exclude<ReturnType<typeof parseBackendArguments>, { help: true }>;

const sharingLine = (sharing: SharingStatus) =>
  `Visor LAN sharing: ${sharing.state}${sharing.url ? ` at ${sharing.url}` : ''}.`;

const openBackendClient = (
  parsed: ParsedBackendCommand,
  root: string,
  resourcesPath: string,
  dependencies: CliDependencies,
) =>
  parsed.command === 'start'
    ? (dependencies.ensure ?? ensureBackend)({
        root,
        resourcesPath,
        daemonPath: installed
          ? join(resourcesPath, DESKTOP_RUNTIME.daemon)
          : join(import.meta.dir, 'daemon.ts'),
      })
    : (dependencies.connect ?? connectBackend)({
        root,
        database: join(root, PROFILE_DATABASE),
      });

const shareFromCli = async (
  client: BackendClient,
  parsed: ParsedBackendCommand,
  root: string,
  dependencies: CliDependencies,
  log: (message: string) => void,
) => {
  try {
    const sharing = await shareBackend(client, {
      root,
      overrides: parsed.command === 'share' ? parsed.sharing : {},
      keepAdvertised: parsed.command === 'start',
      ...dependencies,
    });

    log(sharingLine(sharing));
  } catch (error) {
    const detail =
      error instanceof BackendCliError
        ? error.message
        : `${error instanceof Error ? `${error.message} ` : ''}Check the backend log, configured owner password, private TLS files, hostname and LAN address. See ${INSTANCES_DOCS_URL}.`;

    throw new BackendCliError(`Visor backend is running, but LAN sharing failed. ${detail}`);
  }
};

const handleMissingBackend = (
  command: ParsedBackendCommand['command'],
  log: (message: string) => void,
) => {
  if (command === 'share') {
    throw new BackendCliError('Start the private backend before enabling sharing.');
  }

  if (['appearance', 'instances', 'usage', 'mcp'].includes(command)) {
    throw new BackendCliError('Visor backend is not running.');
  }

  log('Visor backend is not running.');
};

const readInstancesReport = (client: BackendClient) =>
  client.instances().catch((error: unknown) => {
    throw new BackendCliError(
      `The instances check failed. ${error instanceof Error ? error.message : ''} A backend started before this version doesn't have it: restart the backend.`,
    );
  });

const executeBackendCommand = async (
  client: BackendClient,
  parsed: ParsedBackendCommand,
  root: string,
  dependencies: CliDependencies,
  log: (message: string) => void,
) => {
  if (parsed.command === 'appearance') {
    log(
      JSON.stringify(
        'theme' in parsed && parsed.theme
          ? await client.chooseTheme(parsed.theme)
          : await client.appearance(),
      ),
    );

    return;
  }

  if (parsed.command === 'usage') {
    log(JSON.stringify(await client.usage()));

    return;
  }

  if (parsed.command === 'mcp') {
    await runMcpCommand(client, parsed.mcp, parsed.json, log).catch((error: unknown) => {
      throw new BackendCliError(error instanceof Error ? error.message : 'The MCP command failed.');
    });

    return;
  }

  if (parsed.command === 'instances') {
    log(formatInstancesReport(await readInstancesReport(client)));

    return;
  }

  if (parsed.command === 'stop') {
    await client.shutdown();
    log('Visor backend stopped.');

    return;
  }

  if (parsed.command === 'share' || (parsed.command === 'start' && parsed.share)) {
    await shareFromCli(client, parsed, root, dependencies, log);

    return;
  }

  if (parsed.command === 'unshare') {
    log(sharingLine(await client.unshare()));

    return;
  }

  log(`Visor backend is running at ${client.origin}.`);

  if (parsed.command === 'status') {
    log(sharingLine(await client.sharingStatus()));
  }
};

export const runBackendCli = async (args: string[], dependencies: CliDependencies = {}) => {
  const log = dependencies.log ?? console.log;

  if (args[0] === 'auth') {
    // Loaded on demand so the recovery CLI's store and settings code stays out of the window bundle.
    const { AuthRecoveryCliError, runAuthRecoveryCli } = await import('~/server/auth/recovery-cli');

    try {
      await runAuthRecoveryCli(args.slice(1), { log });
    } catch (error) {
      if (error instanceof AuthRecoveryCliError) throw new BackendCliError(error.message);

      throw error;
    }

    return;
  }

  if (args[0] === 'backups' || args[0] === 'restore') {
    const { OfflineBackupCliError, runOfflineBackupCli } =
      await import('~/server/backups/offline-cli');

    try {
      await runOfflineBackupCli(args, { log });
    } catch (error) {
      if (error instanceof OfflineBackupCliError) throw new BackendCliError(error.message);

      throw error;
    }

    return;
  }

  const parsed = parseBackendArguments(args);

  if (parsed.help) {
    log(backendHelp);

    return;
  }

  const root = parsed.root ?? sharedProfilePaths().root;
  const resourcesPath = parsed.resourcesPath ?? defaultBackendResources();
  const client = await openBackendClient(parsed, root, resourcesPath, dependencies);

  if (!client) {
    handleMissingBackend(parsed.command, log);

    return;
  }

  await executeBackendCommand(client, parsed, root, dependencies, log);
};

const backendCliMain = async (args: string[]) => {
  try {
    await runBackendCli(args);
  } catch (error) {
    if (
      error instanceof BackendCliError ||
      error instanceof BackendStartupRefusalError ||
      (error instanceof Error &&
        (error.name === 'NewerStorageError' || error.name === 'UpgradeRequiredError'))
    ) {
      console.error(error.message);
      process.exitCode = 1;

      return;
    }

    await reportCommandFailure(
      'backend',
      'Visor backend command failed. Check the private profile, backend log, and port configuration. Use --help for accepted arguments.',
      error,
    );
  }
};

if (import.meta.main) await backendCliMain(process.argv.slice(2));
