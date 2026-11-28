import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { isLoopbackHost } from '@visor/shared/network';
import { toolRegistration } from '@visor/shared/tool-catalog';

import type { LoginField } from '~/server/vault/bitwarden';

import {
  browserEndpoint,
  logFailure,
  mutate,
  nodeParameter,
  output,
  pageOf,
  Refused,
  type Scope,
  screenParameter,
  withPage,
} from './page';
import type { PaneRelay } from './relay/client';
import { credentialsRefused } from './relay/tools';

// Any sign-in key in .env.agent.local, like ADMIN_PASSWORD or MEMBER_USERNAME.
const CREDENTIAL_KEY = /^[A-Z][A-Z0-9_]*_(?:EMAIL|PASSWORD|USERNAME)$/;

const credential = async ({ config, privateValues }: Scope, key: string) => {
  if (!CREDENTIAL_KEY.test(key))
    throw new Error('Credential keys end in _EMAIL, _PASSWORD or _USERNAME.');

  if (!config.workspace)
    throw new Error('Credential fill needs a working folder with .env.agent.local.');

  try {
    const root = await realpath(config.workspace);
    const path = join(root, '.env.agent.local');

    if ((await realpath(path)) !== path) throw new Error('Credential file must not be a symlink.');

    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

    try {
      const stat = await file.stat();

      if (!stat.isFile() || stat.size > 65536) throw new Error('Invalid credential file.');

      const bytes = Buffer.alloc(65537);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);

      if (bytesRead > 65536) throw new Error('Credential file is too large.');

      const value = parseEnv(bytes.subarray(0, bytesRead).toString('utf8'))[key];

      if (!value || value.length > 4096) throw new Error('Missing credential.');

      privateValues.add(value);
      privateValues.add(encodeURIComponent(value));

      return value;
    } finally {
      await file.close();
    }
  } catch (error) {
    logFailure(privateValues, 'A browser credential could not be read', error);
    // oxlint-disable-next-line preserve-caught-error -- The cause can hold a secret; it's logged scrubbed above.
    throw new Error(
      'Local credential unavailable. Supply the requested key in the working folder’s .env.agent.local, or log in manually.',
    );
  }
};

export const credentialTool = (scope: Scope, relay?: PaneRelay) =>
  defineTool({
    ...toolRegistration('screen_fill_credential'),
    description:
      'Privately fill one local login field from the working folder’s .env.agent.local. Supply ONLY a key NAME ending in _EMAIL, _PASSWORD or _USERNAME, never a secret value. Choose the least-privileged role. Local origin and connected snapshot node rechecked at insertion. Returns only confirmation; no credential contents. No automatic login or submit.',
    parameters: obj({
      screen: screenParameter,
      node: nodeParameter,
      key: str({
        pattern: CREDENTIAL_KEY.source,
        description: 'A key name in .env.agent.local, like ADMIN_PASSWORD.',
      }),
    }),
    executionMode: 'sequential',
    // Neither step's errors carry the value, so the agent hears why it wasn't filled.
    execute: async (args, _api, context) => {
      if (relay) throw credentialsRefused(relay);

      browserEndpoint(scope.config);

      const pageId = pageOf(args.screen);
      const value = await credential(scope, args.key);

      return mutate(scope, pageId, args.node, 'credential', value, context.abortSignal);
    },
  });

const vaultOf = ({ config }: Scope) => {
  if (!config.vault)
    throw new Error(
      'Vault logins only work in chats without a project, once Vaultwarden is set up under Connectors.',
    );

  return config.vault;
};

// Keeps the newest secrets redacted without letting one-time codes grow the list forever.
const remember = (privateValues: Set<string>, value: string) => {
  for (const item of [value, encodeURIComponent(value)]) {
    privateValues.delete(item);
    privateValues.add(item);
  }

  for (const item of privateValues) {
    if (privateValues.size <= 256) break;

    privateValues.delete(item);
  }
};

export const vaultLoginsTool = (scope: Scope) =>
  defineTool({
    ...toolRegistration('vault_logins'),
    description:
      'List the logins in your Vaultwarden vault and in the collection the owner shares with you: name, username, the sites each belongs to, and whether it makes one-time codes. Never passwords. Read-only and safe to repeat.',
    parameters: obj({ search: opt(str({ maxLength: 200 })) }),
    execute: async (args) => {
      const query = args.search?.trim().toLowerCase();

      const logins = (await vaultOf(scope).logins()).filter(
        (login) =>
          !query ||
          [login.name, login.username ?? '', ...login.sites].some((value) =>
            value.toLowerCase().includes(query),
          ),
      );

      return output(
        scope.privateValues,
        logins.map(({ id, ...login }) => ({ login: id, ...login })),
      );
    },
  });

export const fillLoginTool = (scope: Scope, relay?: PaneRelay) =>
  defineTool({
    ...toolRegistration('screen_fill_login'),
    description:
      "Fill one sign-in field from a vault login: its username, its password, or a fresh one-time code. Give the login id from vault_logins and a node from the latest snapshot, never a secret. It fills only on the login's own sites over HTTPS, and the password only into a password field. The value never comes back to you. Submit the form yourself with screen_click.",
    parameters: obj({
      screen: screenParameter,
      node: nodeParameter,
      login: str({ minLength: 1, maxLength: 64 }),
      field: StringEnum(['username', 'password', 'code'] as const),
    }),
    executionMode: 'sequential',
    execute: async (args, _api, context) => {
      if (relay) throw credentialsRefused(relay);

      const vault = vaultOf(scope);
      const login = (await vault.logins()).find((item) => item.id === args.login);

      if (!login) throw new Error('Unknown vault login. List them with vault_logins.');

      const field: LoginField = args.field;
      const value = await vault.secret(login.id, field);

      if (field !== 'username') remember(scope.privateValues, value);

      try {
        return await mutate(
          scope,
          pageOf(args.screen),
          args.node,
          `login-${field}`,
          value,
          context.abortSignal,
          login.sites,
        );
      } catch (error) {
        if (error instanceof Refused) throw error;

        logFailure(scope.privateValues, 'A login field was not filled', error);
        // oxlint-disable-next-line preserve-caught-error -- The cause can hold a secret; it's logged scrubbed above.
        throw new Error(
          'The login was not filled. It only fills on its own sites over HTTPS: check the page, take a fresh snapshot and pick the matching field.',
        );
      }
    },
  });

export const saveLoginTool = (scope: Scope, relay?: PaneRelay) =>
  defineTool({
    ...toolRegistration('vault_save_login'),
    description:
      "Sign up with a password you never see: generates a strong one, saves it with the name and username to your vault (in the collection shared with the owner, when one is set) for this page's site, and fills it into the new-password field. Fill a confirm field afterwards with screen_fill_login, field password, after a fresh snapshot.",
    parameters: obj({
      screen: screenParameter,
      node: nodeParameter,
      name: str({ minLength: 1, maxLength: 200 }),
      username: opt(str({ minLength: 1, maxLength: 320 })),
    }),
    execute: async (args, _api, context) => {
      if (relay) throw credentialsRefused(relay);

      const vault = vaultOf(scope);

      const url = new URL(
        await withPage(
          scope.config,
          pageOf(args.screen),
          context.abortSignal,
          async (_cdp, page) => page.url,
        ),
      );

      if (url.protocol !== 'https:' && !isLoopbackHost(url.hostname))
        throw new Error('Logins are only saved for sites served over HTTPS.');

      const saved = await vault.saveLogin({
        name: args.name,
        site: url.origin,
        ...(args.username ? { username: args.username } : {}),
      });

      remember(scope.privateValues, saved.password);

      try {
        await mutate(
          scope,
          pageOf(args.screen),
          args.node,
          'new-password',
          saved.password,
          context.abortSignal,
          [url.hostname.replace(/^www\./, '')],
        );
      } catch (error) {
        logFailure(scope.privateValues, 'A new password field was not filled', error);
        // oxlint-disable-next-line preserve-caught-error -- The cause can hold a secret; it's logged scrubbed above.
        throw new Error(
          `Saved the login as ${args.name}, but the field wasn't filled. Take a fresh snapshot and fill it with screen_fill_login, field password.`,
        );
      }

      return output(scope.privateValues, {
        saved: args.name,
        login: saved.id,
        filled: 'new password',
      });
    },
  });
