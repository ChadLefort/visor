import { hostname } from 'node:os';

import { getLogger } from '@logtape/logtape';
import type { VaultStatus } from '@visor/shared/integrations/vault';
import { localLabel } from '@visor/shared/sharing/network-names';
import { keepValid, parseOrThrow, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { capture } from '~/server/processes/capture';
import { homeDirectory } from '~/server/runtime/home';
import { searchPath, which } from '~/server/setup/search-path';

import { vaultReady } from './config';
import type { VaultConfig } from './config';

const logger = getLogger(['visor', 'vault', 'bitwarden']);

const reportSkipped = reportOnce();

export type VaultLogin = {
  id: string;
  name: string;
  username?: string;
  sites: string[];
  code: boolean;
};

export type LoginField = 'username' | 'password' | 'code';

export type NewLogin = { name: string; site: string; username?: string };

export type Vault = {
  check: () => Promise<VaultStatus>;
  logins: () => Promise<VaultLogin[]>;
  secret: (id: string, field: LoginField) => Promise<string>;
  saveLogin: (login: NewLogin) => Promise<{ id: string; password: string }>;
  reset: () => Promise<void>;
};

type VaultOptions = {
  config: () => Promise<VaultConfig>;
  folder: string;
  binary?: string;
};

const optional = z.optional(z.unknown());

const BwItemSchema = z.object({
  id: optional,
  type: optional,
  name: optional,
  login: z.nullish(
    z.object({
      username: optional,
      password: optional,
      totp: optional,
      uris: z.nullish(z.array(z.object({ uri: optional, match: optional }))),
    }),
  ),
});

type BwItem = z.infer<typeof BwItemSchema>;

const StatusSchema = z.object({
  status: z.nullish(z.string()),
  serverUrl: z.nullish(z.string()),
  userEmail: z.nullish(z.string()),
});

const CollectionsSchema = z.array(
  z.object({
    id: z.nullish(z.string()),
    name: z.nullish(z.string()),
    organizationId: z.nullish(z.string()),
  }),
);

const ITEM_ID = /^[0-9a-f-]{36}$/i;

// Bitwarden's "Never" match: the address is kept for reference and never filled.
const NEVER = 5;

const SYNC_AFTER = 60_000;

class VaultLocked extends Error {}

// Bitwarden keeps addresses as typed, so `github.com` gets a scheme before it's read.
const host = (uri: unknown) => {
  const text = typeof uri === 'string' ? uri.trim() : '';

  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);

    return ['http:', 'https:'].includes(url.protocol)
      ? url.hostname.replace(/^www\./, '')
      : undefined;
  } catch {
    // Malformed sites cannot authorize filling a vault credential.

    return undefined;
  }
};

const loginOf = (item: BwItem): VaultLogin | undefined => {
  if (item.type !== 1 || typeof item.id !== 'string' || !item.login) return undefined;

  const sites = [
    ...new Set(
      (item.login.uris ?? [])
        .filter((uri) => uri.match !== NEVER)
        .map((uri) => host(uri.uri))
        .filter((site): site is string => Boolean(site)),
    ),
  ];

  if (!sites.length) return undefined;

  const username = typeof item.login.username === 'string' ? item.login.username : '';

  return {
    id: item.id,
    name: typeof item.name === 'string' && item.name ? item.name : (sites[0] ?? ''),
    ...(username ? { username } : {}),
    sites,
    code: typeof item.login.totp === 'string' && item.login.totp.length > 0,
  };
};

const parse = <S extends z.core.$ZodType>(text: string, schema: S) =>
  parseOrThrow(
    schema,
    JSON.parse(text),
    () => new Error('The Bitwarden CLI answered in a way Visor can’t read.'),
  );

// The CLI's first line says what went wrong; the rest is its stack.
const message = (stderr: string) =>
  Bun.stripANSI(stderr).trim().split('\n')[0]?.slice(0, 200) || 'Bitwarden CLI failed.';

export const createVault = ({ config, folder: directory, binary }: VaultOptions): Vault => {
  let session: string | undefined;
  let syncedAt = 0;
  let queue: Promise<unknown> = Promise.resolve();

  const executable = () => {
    const found = binary ?? which('bw');

    if (!found) {
      throw new Error(
        `Install the Bitwarden CLI (bw) on ${localLabel(hostname())}, where Visor runs.`,
      );
    }

    return found;
  };

  const bw = async (
    args: string[],
    { env = {}, stdin }: { env?: Record<string, string>; stdin?: string } = {},
  ) => {
    const { code, stdout, stderr } = await capture([executable(), ...args, '--nointeraction'], {
      env: {
        PATH: searchPath(),
        HOME: homeDirectory(),
        BITWARDENCLI_APPDATA_DIR: directory,
        NO_COLOR: '1',
        ...(session ? { BW_SESSION: session } : {}),
        ...env,
      },
      input: stdin,
      timeout: 60_000,
    });

    if (code === 0) return stdout;

    if (/locked|session|not logged in/i.test(stderr)) throw new VaultLocked(message(stderr));

    throw new Error(message(stderr));
  };

  // One call at a time: the CLI keeps its state in one data folder.
  const serial = <T>(work: () => Promise<T>) => {
    const next = queue.then(work, work);

    queue = next.catch(
      () => /* The caller receives the failure; later vault operations must still run. */ undefined,
    );

    return next;
  };

  const unlock = async () => {
    const settings = await config();

    if (!vaultReady(settings)) throw new Error('Set up Vaultwarden under Connectors first.');

    session = undefined;

    const status = parse(await bw(['status']), StatusSchema);
    let signedIn = status.status !== 'unauthenticated';

    if ((status.serverUrl ?? '').replace(/\/$/, '') !== settings.url) {
      if (signedIn) await bw(['logout']);

      await bw(['config', 'server', settings.url]);
      signedIn = false;
    }

    if (!signedIn) {
      await bw(['login', '--apikey'], {
        env: { BW_CLIENTID: settings.clientId, BW_CLIENTSECRET: settings.clientSecret },
      });
    }

    // The password reaches the CLI through its own environment only, never its arguments.
    const token = (
      await bw(['unlock', '--raw', '--passwordenv', 'VISOR_VAULT_PASSWORD'], {
        env: { VISOR_VAULT_PASSWORD: settings.password },
      })
    ).trim();

    if (!token) throw new Error('Vaultwarden did not unlock.');

    session = token;
    syncedAt = 0;
  };

  const unlocked = <T>(work: () => Promise<T>) =>
    serial(async () => {
      if (!session) await unlock();

      try {
        return await work();
      } catch (error) {
        if (!(error instanceof VaultLocked)) throw error;

        await unlock();

        return work();
      }
    });

  const synced = async () => {
    if (Date.now() - syncedAt < SYNC_AFTER) return;

    await bw(['sync']);
    syncedAt = Date.now();
  };

  const logins = () =>
    unlocked(async () => {
      await synced();

      return keepValid(
        parse(await bw(['list', 'items']), z.array(z.unknown())),
        BwItemSchema,
        ({ index, problem }) => {
          reportSkipped([index, problem], () => {
            logger.warning('Vault item {index} was skipped: {problem}', { index, problem });
          });
        },
      )
        .map(loginOf)
        .filter((login): login is VaultLogin => Boolean(login));
    });

  const collection = async (name: string | undefined) => {
    if (!name) return {};

    const found = parse(
      await bw(['list', 'collections', '--search', name]),
      CollectionsSchema,
    ).find((item) => item.name === name);

    if (!found?.id || !found.organizationId) {
      throw new Error(`The agent can't see a collection named ${name}.`);
    }

    return { organizationId: found.organizationId, collectionIds: [found.id] };
  };

  return {
    check: async () => {
      if (!vaultReady(await config())) return { connected: false };

      try {
        const found = await logins();
        const status = await serial(() => bw(['status']));
        const account = parse(status, StatusSchema).userEmail;

        return { connected: true, logins: found.length, ...(account ? { account } : {}) };
      } catch (error) {
        return {
          connected: false,
          error: error instanceof Error ? error.message : 'Vaultwarden did not answer.',
        };
      }
    },
    logins,
    secret: (id, field) => {
      if (!ITEM_ID.test(id)) return Promise.reject(new Error('Unknown vault login.'));

      return unlocked(async () => {
        if (field === 'code') return (await bw(['get', 'totp', id])).trim();

        const item = parse(await bw(['get', 'item', id]), BwItemSchema);
        const value = field === 'username' ? item.login?.username : item.login?.password;

        if (typeof value !== 'string' || !value) throw new Error(`That login has no ${field}.`);

        return value;
      });
    },
    saveLogin: ({ name, site, username }) =>
      unlocked(async () => {
        const settings = await config();

        const password = (
          await bw([
            'generate',
            '--uppercase',
            '--lowercase',
            '--number',
            '--special',
            '--length',
            '24',
          ])
        ).trim();

        const item = {
          ...(await collection(settings.collection)),
          type: 1,
          name,
          notes: 'Saved by Visor.',
          favorite: false,
          login: { username: username ?? null, password, uris: [{ uri: site, match: null }] },
        };

        // The new password goes in on stdin, so it never shows in the process list.
        const created = parse(
          await bw(['create', 'item'], {
            stdin: Buffer.from(JSON.stringify(item)).toString('base64'),
          }),
          z.object({ id: optional }),
        );

        if (typeof created.id !== 'string') throw new Error('Vaultwarden did not save the login.');

        syncedAt = 0;

        return { id: created.id, password };
      }),
    reset: () =>
      serial(async () => {
        session = undefined;
        syncedAt = 0;
        await bw(['logout']).catch(() => {
          logger.warning('The vault CLI could not sign out.');

          return undefined;
        });
      }),
  };
};
