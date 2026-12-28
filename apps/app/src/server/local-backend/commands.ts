import { access } from 'node:fs/promises';

import type { BackendSignIn } from '@visor/shared/auth/backend-sign-in';
import type { NewRelease } from '@visor/shared/build/new-release';
import { docsUrl } from '@visor/shared/site';
import { DEFAULT_MCP_TIER, MCP_TIER_INFO } from '@visor/shared/tools/agent-mcp';
import { MCP_TIERS } from '@visor/shared/tools/tool-catalog';

import { sharedProfilePaths } from '~/server/database/profile-paths';
import { formatInstancesReport } from '~/server/instances/check-report';
import { discoverLanAddress } from '~/server/sharing/lan-address';
import { certificateHostname, sharingTlsFiles } from '~/server/sharing/rules';
import type { SharingOptions, SharingStatus } from '~/server/sharing/sharing-schemas';

import { backendDaemonPath, defaultBackendResources, parseBackendArguments } from './arguments';
import { BackendCliError } from './cli-error';
import { connectBackend } from './control';
import type { BackendClient } from './control';
import { existingRoot } from './control-files';
import { bundledKeeper, ensureBackend, spawnDaemon } from './launch';
import { launchBackend } from './launch-command';
import { createLoginAgent, daemonLaunch, userSystemctl } from './login-agent';
import { runMcpCommand } from './mcp-cli';
import { resolveOwnerAccount } from './owner-environment';

const INSTANCES_DOCS_URL = docsUrl('settings/instances/');
const SIGN_IN_DOCS_URL = docsUrl('install/signing-in/#device-sign-in');

const backendHelp = `Visor backend

Usage: backend-cli start [--share] [--root PATH] [--resources PATH]
       backend-cli launch [--root PATH] [--resources PATH]
       backend-cli <status|stop|unshare> [--root PATH] [--resources PATH]
       backend-cli share [--address IP] [--certificate FILE] [--key FILE]
                         [--hostname NAME] [--root PATH] [--resources PATH]
       backend-cli appearance [--theme ID] [--root PATH] [--resources PATH]
       backend-cli instances [--root PATH] [--resources PATH]
       backend-cli usage [--root PATH] [--resources PATH]
       backend-cli session [--root PATH] [--resources PATH]
       backend-cli mcp token create NAME [--tier ${MCP_TIERS.join('|')}] [--json]
       backend-cli mcp token list [--json]
       backend-cli mcp token revoke NAME
       backend-cli mcp status [--json]
       backend-cli at-login <on|off>
       backend-cli backups
       backend-cli restore NAME
       backend-cli auth <status|reset-password|reset-2fa|clear-passkeys|disable-oidc|unlock|recover> [--root PATH]
       backend-cli --help

  start       Join the verified backend, or start a detached backend.
  --share     Enable LAN sharing after start; keep an already advertised URL.
  launch      Join the verified backend, or start it from this app's bundle, and
              print one line of JSON: {origin, claim, expiresAt, started}, a one-time
              sign-in to POST as {claim} to <origin>/api/auth/local-launch.
              started is false when it joined a backend that already ran.
              On failure, {error: {code, message}}, with code newer-backend,
              refused, start-failed or no-claim, and exit status 1.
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
  session     Print the verified backend's address and a one-time sign-in as JSON,
              for this computer's own clients like visor chat. It signs in as the
              owner and stops working after 30 seconds.
  mcp token   Manage the MCP clients that may use Visor's tools, as Settings, Tools,
              skills and MCP does. create prints the client's token once: Visor keeps
              only its hash. --tier sets what it may call, ${DEFAULT_MCP_TIER} unless given:
${MCP_TIERS.map((tier) => `                ${tier.padEnd(11)}${MCP_TIER_INFO[tier].description}`).join('\n')}
              revoke stops a client's token at once. --json prints one line of JSON.
  mcp status  Say where the MCP endpoint is, whether it answers, and which clients
              the owner let in.
  at-login    Start the backend when you log in, or stop doing so. For the terminal
              download; the app has it in Settings, Background.
  backups     List backups in ~/.visor-backups without starting the backend.
  restore     Restore a backup while the backend is stopped.
  --root      Absolute private profile directory (default: ~/.config/visor).
  --resources Absolute application resources directory (default: dist in source,
              or the installed application resources for the bundled CLI).

Closing the native window leaves the backend running. Options select paths only.
`;

type ShareOptions = {
  root: string;
  overrides?: Partial<SharingOptions>;
  keepAdvertised?: boolean;
};

export const shareBackend = async (
  client: BackendClient,
  { root, overrides = {}, keepAdvertised = false }: ShareOptions,
): Promise<SharingStatus> => {
  if (keepAdvertised) {
    const current = await client.sharingStatus();

    if (current.state === 'advertising') return current;
  }

  const tls = sharingTlsFiles(root);
  const certificateFile = overrides.certificateFile ?? tls.certificate;
  const privateKeyFile = overrides.privateKeyFile ?? tls.privateKey;
  const given = overrides.certificateFile !== undefined || overrides.privateKeyFile !== undefined;

  const files = await Promise.all(
    [certificateFile, privateKeyFile].map((path) => access(path)),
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
      address = await discoverLanAddress();
    } catch (error) {
      const reason = error instanceof Error ? error.message.trim() : '';

      throw new BackendCliError(
        `Cannot discover the active LAN IPv4 address.${reason ? ` ${reason}` : ''} Use share --address IP.`,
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
  log?: (message: string) => void;
  isTty?: () => boolean;
};

type ParsedBackendCommand = Exclude<ReturnType<typeof parseBackendArguments>, { help: true }>;

const sharingLine = (sharing: SharingStatus) =>
  `Visor LAN sharing: ${sharing.state}${sharing.url ? ` at ${sharing.url}` : ''}.`;

const releaseLine = ({ title, url, command }: NewRelease) =>
  command ? `${title}. Update with ${command}, or see ${url}` : `${title}: ${url}`;

const logNewRelease = async (client: BackendClient, log: (message: string) => void) => {
  // oxlint-disable-next-line visor/comments -- the CLI can be newer than the backend that runs
  // A backend from before this question refuses it.
  const release = await client.newRelease().catch(() => undefined);

  if (release) log(releaseLine(release));
};

const openBackendClient = async (
  parsed: ParsedBackendCommand,
  root: string,
  resourcesPath: string,
) => {
  if (parsed.command === 'start') {
    return ensureBackend(
      {
        root,
        resourcesPath,
        daemonPath: await backendDaemonPath(resourcesPath),
      },
      { spawn: spawnDaemon(await bundledKeeper()) },
    );
  }

  const existing = await existingRoot(root);

  return existing ? connectBackend({ root: existing }) : undefined;
};

const shareFromCli = async (
  client: BackendClient,
  parsed: ParsedBackendCommand,
  root: string,
  log: (message: string) => void,
) => {
  try {
    const sharing = await shareBackend(client, {
      root,
      overrides: parsed.command === 'share' ? parsed.sharing : {},
      keepAdvertised: parsed.command === 'start',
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

const startAtLogin = async (
  enabled: boolean,
  { root, resourcesPath }: { root: string; resourcesPath: string },
) => {
  const daemon = await backendDaemonPath(resourcesPath);
  const launch = daemonLaunch(['', daemon, '--root', root, '--resources', resourcesPath]);

  if (!launch) {
    throw new BackendCliError(
      'Only the terminal download sets this here. In the app, use Settings, Background. From a checkout, run bun run setup --service.',
    );
  }

  const agent = createLoginAgent({
    launch,
    account: resolveOwnerAccount,
    platform: process.platform,
    systemctl: userSystemctl,
  });

  await agent.setEnabled(enabled).catch((error: unknown) => {
    throw new BackendCliError(error instanceof Error ? error.message : String(error));
  });
};

const NOT_RUNNING = 'Visor backend is not running. Start it with visor durable start.';

const handleMissingBackend = (
  command: ParsedBackendCommand['command'],
  log: (message: string) => void,
) => {
  if (command === 'share') {
    throw new BackendCliError('Start the private backend before enabling sharing.');
  }

  if (['appearance', 'instances', 'usage', 'session', 'mcp'].includes(command)) {
    throw new BackendCliError(NOT_RUNNING);
  }

  log(NOT_RUNNING);
};

const readInstancesReport = (client: BackendClient) =>
  client.instances().catch((error: unknown) => {
    throw new BackendCliError(
      `The instances check failed. ${error instanceof Error ? error.message : ''} A backend started before this version doesn't have it: restart the backend.`,
    );
  });

const claimSignIn = async (client: BackendClient): Promise<BackendSignIn> => {
  const { claim } = await client.claimSession().catch((error: unknown) => {
    throw new BackendCliError(
      `Visor didn't sign this terminal in. ${error instanceof Error ? error.message : ''} See ${SIGN_IN_DOCS_URL}.`,
    );
  });

  return { origin: client.origin, claim };
};

const executeBackendCommand = async (
  client: BackendClient,
  parsed: ParsedBackendCommand,
  root: string,
  { log, isTty }: Required<CliDependencies>,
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

  if (parsed.command === 'session') {
    log(JSON.stringify(await claimSignIn(client)));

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
    await shareFromCli(client, parsed, root, log);

    return;
  }

  if (parsed.command === 'unshare') {
    log(sharingLine(await client.unshare()));

    return;
  }

  log(`Visor backend is running at ${client.origin}.`);

  if (parsed.command === 'status') {
    log(sharingLine(await client.sharingStatus()));

    if (isTty()) await logNewRelease(client, log);
  }
};

export const runBackendCli = async (args: string[], dependencies: CliDependencies = {}) => {
  const log = dependencies.log ?? console.log;
  const isTty = dependencies.isTty ?? (() => process.stdout.isTTY);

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
      await runOfflineBackupCli(args, log);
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

  if (parsed.command === 'launch') {
    await launchBackend({ root, resourcesPath, log });

    return;
  }

  if (parsed.command === 'at-login') {
    await startAtLogin(parsed.enabled, { root, resourcesPath });
    log(
      parsed.enabled
        ? 'Visor starts when you log in, from the next login on.'
        : 'Visor no longer starts when you log in.',
    );

    return;
  }

  const client = await openBackendClient(parsed, root, resourcesPath);

  if (!client) {
    handleMissingBackend(parsed.command, log);

    return;
  }

  await executeBackendCommand(client, parsed, root, { log, isTty });
};
