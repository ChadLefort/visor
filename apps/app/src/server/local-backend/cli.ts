import { X509Certificate } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join } from 'node:path';

import { DESKTOP_RUNTIME, PROFILE_DATABASE } from '@visor/shared/desktop-runtime';

import { sharedProfilePaths } from '@/server/database/profile-paths';
import { formatInstancesReport } from '@/server/instances/check-report';
import { reportCommandFailure } from '@/server/logging/logging';
import { discoverLanAddress } from '@/server/sharing/lan-address';
import { LOCAL_HOSTNAME, sharingTlsFiles } from '@/server/sharing/rules';
import type { SharingOptions, SharingStatus } from '@/server/sharing/sharing-runtime';

import { defaultBackendResources, installed, parseBackendArguments } from './arguments';
import { type BackendClient, connectBackend } from './control';
import { ensureBackend } from './launch';

export const backendHelp = `Visor backend

Usage: backend-cli start [--share] [--root PATH] [--resources PATH]
       backend-cli <status|stop|unshare> [--root PATH] [--resources PATH]
       backend-cli share [--address IP] [--certificate FILE] [--key FILE]
                         [--hostname NAME] [--root PATH] [--resources PATH]
       backend-cli appearance [--theme ID] [--root PATH] [--resources PATH]
       backend-cli instances [--root PATH] [--resources PATH]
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
              against, whether it takes the link key, its build and sharing,
              and the Visors nearby. Changes nothing and prints no secrets.
  --root      Absolute private profile directory (default: ~/.config/visor).
  --resources Absolute application resources directory (default: dist in source,
              or the installed application resources for the bundled CLI).

Closing the native window leaves the backend running. Options select paths only.
`;

class BackendCliError extends Error {}

type ShareOptions = Pick<CliDependencies, 'discoverAddress' | 'checkFile'> & {
  root: string;
  overrides?: Partial<SharingOptions>;
  /** Leave sharing that is already advertised alone instead of restarting it. */
  keepAdvertised?: boolean;
};

/**
 * The .local name the sharing certificate was made for. A second computer on the LAN gets its own,
 * like visor-imac.local, so restarts keep its name instead of taking visor.local again.
 */
export const certificateHostname = async (file: string) => {
  try {
    return new X509Certificate(await Bun.file(file).bytes()).subjectAltName
      ?.split(', ')
      .map((entry) => /^DNS:(.+)$/.exec(entry)?.[1])
      .find((name) => name !== undefined && LOCAL_HOSTNAME.test(name));
  } catch {
    // An unreadable certificate cannot supply a verified sharing hostname.
    return undefined;
  }
};

// Enables LAN HTTPS with the profile's TLS files and this machine's LAN address unless overridden.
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
      'Supply readable TLS certificate and key files, or leave out --certificate and --key to use the certificate Visor makes. See https://visor.chadlefort.com/docs/settings/instances/.',
    );
  }

  let address = overrides.address;

  if (!address) {
    try {
      address = await (discoverAddress ?? discoverLanAddress)();
    } catch {
      throw new BackendCliError(
        'Cannot discover the active LAN IPv4 address. Use share --address IP.',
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
        : `${error instanceof Error ? `${error.message} ` : ''}Check the backend log, configured owner password, private TLS files, hostname and LAN address. See https://visor.chadlefort.com/docs/settings/instances/.`;

    throw new BackendCliError(`Visor backend is running, but LAN sharing failed. ${detail}`);
  }
};

export const runBackendCli = async (args: string[], dependencies: CliDependencies = {}) => {
  const log = dependencies.log ?? console.log;
  const parsed = parseBackendArguments(args);

  if (parsed.help) {
    log(backendHelp);

    return;
  }

  const root = parsed.root ?? sharedProfilePaths().root;
  const resourcesPath = parsed.resourcesPath ?? defaultBackendResources();
  const client = await openBackendClient(parsed, root, resourcesPath, dependencies);

  if (!client) {
    if (parsed.command === 'share') {
      throw new BackendCliError('Start the private backend before enabling sharing.');
    }

    if (parsed.command === 'appearance' || parsed.command === 'instances')
      throw new BackendCliError('Visor backend is not running.');

    log('Visor backend is not running.');

    return;
  }

  // One line of JSON, which the visor CLI reads to wear the owner's theme.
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

  if (parsed.command === 'instances') {
    const report = await client.instances().catch((error: unknown) => {
      throw new BackendCliError(
        `The instances check failed. ${error instanceof Error ? error.message : ''} A backend started before this version doesn't have it: restart the backend.`,
      );
    });

    log(formatInstancesReport(report));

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

/** Runs one backend command for a person and sets the exit code. */
export const backendCliMain = async (args: string[]) => {
  try {
    await runBackendCli(args);
  } catch (error) {
    if (error instanceof BackendCliError) {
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
