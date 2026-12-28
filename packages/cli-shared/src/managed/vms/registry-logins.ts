import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { giveVmLogins, shortId, VmError, vmExec } from '@visor/cli-shared/vms/devvm';
import type { VmLogin } from '@visor/cli-shared/vms/devvm';
import { execa } from 'execa';

const GITHUB_PACKAGES = 'npm.pkg.github.com';

const optional = (path: string) => readFile(path, 'utf8').catch(() => '');

// A repository's own file, never a link: a committed link to the owner's ~/.npmrc would name every
// registry the owner has a login for.
const ownFile = async (path: string) =>
  (await lstat(path).then(
    (entry) => entry.isFile(),
    () => false,
  ))
    ? optional(path)
    : '';

const hostOf = (address: string) => address.toLowerCase().replace(/:443$/, '');

const repositoryRegistries = async (workspace: string) => {
  const config = `${await ownFile(join(workspace, '.npmrc'))}\n${await ownFile(join(workspace, '.yarnrc.yml'))}`;

  return new Set(
    [...config.matchAll(/(?:^|[\s"'=])(?:https?:)?\/\/([a-z0-9.-]+(?::\d+)?)/gim)].map(
      ([, address = '']) => hostOf(address),
    ),
  );
};

const LOGIN_LINE = /^(\/\/([^/\s=]+)[^\s=]*:(_authToken|_auth|_password|username))=(.*)$/;

const decoded = (text: string) => Buffer.from(text, 'base64').toString('utf8');

const encoded = (text: string) => Buffer.from(text, 'utf8').toString('base64');

const secretIn = (kind: string, value: string) => {
  if (kind === '_authToken') return { secret: value, written: (held: string) => held };

  if (kind === '_password') return { secret: decoded(value), written: encoded };

  const [, user = '', secret = ''] = /^([^:]*):(.*)$/s.exec(decoded(value)) ?? [];

  return { secret, written: (held: string) => encoded(`${user}:${held}`) };
};

type Line = {
  host: string;
  setting: string;
  secret?: string;
  write: (held: string) => string;
};

const lineOf = (line: string): Line | undefined => {
  const [, setting = '', address = '', kind = '', quoted = ''] = LOGIN_LINE.exec(line) ?? [];
  const value = quoted.trim().replace(/^(["'])(.*)\1$/, '$2');
  const host = hostOf(address);

  if (!value) return undefined;

  if (kind === 'username' || value.includes('${')) return { host, setting, write: () => line };

  const { secret, written } = secretIn(kind, value);

  return secret
    ? { host, setting, secret, write: (held) => `${setting}=${written(held)}` }
    : undefined;
};

const githubToken = async () => {
  const { stdout, exitCode } = await execa('gh', ['auth', 'token'], {
    stdin: 'ignore',
    reject: false,
  });

  return exitCode === 0 ? stdout.trim() : '';
};

export type RegistryLogins = { token: string; lines: Line[] };

export const registryLoginsOf = async (
  workspace: string,
  { home = homedir(), readToken = githubToken } = {},
): Promise<RegistryLogins> => {
  const registries = await repositoryRegistries(workspace);
  const token = registries.has(GITHUB_PACKAGES) ? await readToken() : '';

  const lines = (await optional(join(home, '.npmrc')))
    .split('\n')
    .flatMap((line) => lineOf(line.trim()) ?? [])
    .filter(({ host }) => registries.has(host));

  const ownLine =
    token && !lines.some(({ host }) => host === GITHUB_PACKAGES)
      ? lineOf(`//${GITHUB_PACKAGES}/:_authToken=${token}`)
      : undefined;

  return { token, lines: ownLine ? [...lines, ownLine] : lines };
};

const KEEP_LINES = `umask 077
file=$HOME/.npmrc
touch "$file"
merged=$(awk '/^\\/\\// { name = $0; sub(/=.*/, "", name); if (seen[name]++) next } { print }' - "$file")
printf '%s\\n' "$merged" > "$file"`;

const variableOf = (setting: string) => `VISOR_LOGIN_${shortId(setting).toUpperCase()}`;

const TOKEN = 'NODE_AUTH_TOKEN';

export const giveRegistryLogins = async (
  folder: string,
  { token, lines }: RegistryLogins,
  options?: Parameters<typeof giveVmLogins>[2],
  run?: Parameters<typeof giveVmLogins>[3],
): Promise<string[]> => {
  if (!lines.length) return [];

  const logins: VmLogin[] = [
    ...(token ? [{ host: GITHUB_PACKAGES, variable: TOKEN, value: token }] : []),
    ...lines.flatMap(({ host, setting, secret }) =>
      secret ? [{ host, variable: variableOf(setting), value: secret }] : [],
    ),
  ];

  const { placeholders, refused } = await giveVmLogins(folder, logins, options, run);

  const without = new Set(
    lines.flatMap(({ host, setting }) => (refused.has(variableOf(setting)) ? [host] : [])),
  );

  const written = lines.flatMap(({ host, setting, secret, write }) => {
    const held = placeholders.get(variableOf(setting));

    if (without.has(host)) return [];

    if (secret && !held) throw new VmError("devvm didn't give the VM its registry logins.");

    return [write(held ?? '')];
  });

  const leftOut = logins.flatMap(({ host, variable }) => {
    const why = refused.get(variable);

    return why === undefined
      ? []
      : [`The VM has no ${variable === TOKEN ? TOKEN : 'login'} for ${host}. ${why}`];
  });

  if (!written.length) return leftOut;

  const { exitCode, output } = await vmExec(
    folder,
    folder,
    ['sh', '-ec', KEEP_LINES],
    { capture: true, input: `${written.join('\n')}\n` },
    run,
  );

  if (exitCode !== 0) throw new VmError(`The VM couldn't keep its registry logins: ${output}`);

  return leftOut;
};
