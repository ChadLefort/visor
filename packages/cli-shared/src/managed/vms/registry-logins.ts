import { createHash } from 'node:crypto';

import { withVmLogins } from '@visor/cli-shared/vms/devvm';
import type { VmLogin } from '@visor/cli-shared/vms/devvm';

const LOGIN_LINE = /^(\/\/([^/\s=]+)[^\s=]*:(_authToken|_auth|_password|username))=(.*)$/;

const decoded = (text: string) => Buffer.from(text, 'base64').toString('utf8');

const encoded = (text: string) => Buffer.from(text, 'utf8').toString('base64');

const secretIn = (kind: string, value: string) => {
  if (kind === '_authToken') return { secret: value, written: (held: string) => held };

  if (kind === '_password') return { secret: decoded(value), written: encoded };

  const [, user = '', secret = ''] = /^([^:]*):(.*)$/s.exec(decoded(value)) ?? [];

  return { secret, written: (held: string) => encoded(`${user}:${held}`) };
};

type Line = { host: string; secret?: string; write: (held: string) => string };

// oxlint-disable-next-line visor/comments -- devvm puts a secret only into requests to port 443
const reachable = (host: string) => !host.includes(':') || host.endsWith(':443');

const lineOf = (line: string): Line | undefined => {
  const [, setting = '', address = '', kind = '', quoted = ''] = LOGIN_LINE.exec(line) ?? [];
  const value = quoted.trim().replace(/^(["'])(.*)\1$/, '$2');
  const host = address.toLowerCase().replace(/:443$/, '');

  if (!value || !reachable(address)) return undefined;

  if (kind === 'username' || value.includes('${')) return { host, write: () => line };

  const { secret, written } = secretIn(kind, value);

  return secret ? { host, secret, write: (held) => `${setting}=${written(held)}` } : undefined;
};

export const withRegistryLogins = <T>(
  { folder, workspace, tokenHost }: { folder: string; workspace: string; tokenHost: string },
  credentials: string,
  install: (placeholders: string) => Promise<T>,
  run?: Parameters<typeof withVmLogins>[3],
) => {
  const [token = '', ...rest] = credentials.split('\n');
  const lines = rest.flatMap((line) => lineOf(line) ?? []);

  const logins: VmLogin[] = [
    ...(token ? [{ host: tokenHost, value: token }] : []),
    ...lines.flatMap(({ host, secret }) => (secret ? [{ host, value: secret }] : [])),
  ].filter(
    ({ host, value }, index, all) =>
      all.findIndex((login) => login.host === host && login.value === value) === index,
  );

  const id = createHash('sha256').update(workspace).digest('hex').slice(0, 12);

  return withVmLogins(
    { folder, id },
    logins,
    (placeholders) => {
      const heldFor = (host: string, value = '') =>
        placeholders[logins.findIndex((login) => login.host === host && login.value === value)] ??
        '';

      return install(
        [
          heldFor(tokenHost, token),
          ...lines.map(({ host, secret, write }) => write(heldFor(host, secret))),
          '',
        ].join('\n'),
      );
    },
    run,
  );
};
