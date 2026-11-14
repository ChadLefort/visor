// Copies Visor's integration into a Home Assistant config folder, here or over SSH, replacing the
// copy already there. Restart Home Assistant afterwards to load it.
//
//   bun run home-assistant:copy -- /path/to/homeassistant/config
//   bun run home-assistant:copy -- user@host:/path/to/homeassistant/config

import { cp, readdir, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

const SOURCE = resolve(import.meta.dir, '../custom_components/visor');
const PYCACHE = '__pycache__';

/** Where the config folder is: a local path, or a `host:path` reached over SSH. */
export type Destination =
  { kind: 'local'; path: string } | { kind: 'remote'; host: string; path: string };

const USAGE =
  'Give the Home Assistant config folder, the one holding configuration.yaml: a path, or host:path.';

// `host:path` as scp writes it; a path with a slash or a dot before any colon stays local.
const REMOTE = /^([^\s/:]+):(.+)$/;

export const parseDestination = (argument: string | undefined): Destination => {
  const value = argument?.trim();

  if (!value || /[\n\r]/.test(value)) throw new Error(USAGE);

  const remote = REMOTE.exec(value);

  if (remote?.[1] && remote[2] && !remote[1].startsWith('.'))
    return { kind: 'remote', host: remote[1], path: remote[2] };

  return { kind: 'local', path: resolve(value) };
};

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Replaces `custom_components/visor` in a config folder on this machine. */
export const copyLocal = async (config: string, source = SOURCE) => {
  if (!(await exists(join(config, 'configuration.yaml'))))
    throw new Error(`${config} has no configuration.yaml. ${USAGE}`);

  const target = join(config, 'custom_components', 'visor');
  // Home Assistant writes `__pycache__` as its own user, often root, so the old copy's files go
  // and that folder stays; Python rebuilds stale caches by itself.
  const old = await readdir(target).catch(() => []);

  await Promise.all(
    old
      .filter((name) => name !== PYCACHE)
      .map((name) => rm(join(target, name), { recursive: true, force: true })),
  );
  await cp(source, target, {
    recursive: true,
    filter: (path) => !path.includes('__pycache__'),
  });

  return target;
};

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * The two ends of replacing the integration on another machine: this side packs the folder, and
 * the other checks it's a config folder, clears the old copy's files (leaving `__pycache__`, which
 * Home Assistant may own as root) and unpacks the new ones.
 */
export const remoteCommands = ({ host, path }: { host: string; path: string }, source = SOURCE) => {
  const base = path.replace(/\/+$/, '');
  const folder = `${base}/custom_components`;
  const target = `${folder}/${basename(source)}`;

  return {
    pack: [
      'tar',
      '--no-xattrs',
      '--exclude',
      PYCACHE,
      '-czf',
      '-',
      '-C',
      dirname(source),
      basename(source),
    ],
    unpack: [
      'ssh',
      host,
      [
        `test -f ${quote(`${base}/configuration.yaml`)}`,
        `mkdir -p ${quote(target)}`,
        `find ${quote(target)} -mindepth 1 -maxdepth 1 ! -name ${PYCACHE} -exec rm -rf {} +`,
        `tar -xzf - -C ${quote(folder)}`,
      ].join(' && '),
    ],
  };
};

const FAILED = 'Check the host and that the folder holds configuration.yaml.';

const sendRemote = async (commands: ReturnType<typeof remoteCommands>) => {
  // macOS tar would otherwise add its `._` resource files.
  const env = { ...process.env, COPYFILE_DISABLE: '1' };
  const pack = Bun.spawn(commands.pack, { stdout: 'pipe', stderr: 'inherit', env });
  const unpack = Bun.spawn(commands.unpack, {
    stdin: pack.stdout,
    stdout: 'inherit',
    stderr: 'inherit',
    env,
  });
  const [packed, unpacked] = await Promise.all([pack.exited, unpack.exited]);

  if (packed !== 0) throw new Error(`tar failed to pack the integration. ${FAILED}`);

  if (unpacked !== 0) throw new Error(`ssh failed to replace the integration. ${FAILED}`);
};

if (import.meta.main) {
  const destination = parseDestination(process.argv[2]);

  if (destination.kind === 'local') {
    console.log(`Copied the integration to ${await copyLocal(destination.path)}.`);
  } else {
    await sendRemote(remoteCommands(destination));

    console.log(
      `Copied the integration to ${destination.host}:${destination.path}/custom_components/visor.`,
    );
  }

  console.log('Restart Home Assistant to load it.');
}
