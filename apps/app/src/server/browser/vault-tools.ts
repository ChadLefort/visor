import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import type { Static } from '@earendil-works/pi-schema';
import { isLoopbackHost } from '@visor/shared/network';
import { objectKeys } from '@visor/shared/object-keys';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';

import { pageScreen } from '~/server/devices/screens';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import type { LoginField } from '~/server/vault/bitwarden';

import { mutate } from './act';
import {
  assertBrowser,
  logFailure,
  newestPage,
  nodeParameter,
  output,
  pageOf,
  screenParameter,
  withPage,
} from './page';
import type { Scope } from './page';
import { Refused } from './refusal';
import type { PaneRelay } from './relay/client';
import { credentialsRefused } from './relay/tools';
import { inTurn } from './turns';

const CREDENTIAL_KEY = /^[A-Z][A-Z0-9_]*_(?:EMAIL|PASSWORD|USERNAME)$/;

const credential = async ({ config, privateValues }: Scope, key: string) => {
  if (!CREDENTIAL_KEY.test(key)) {
    throw new Error('Credential keys end in _EMAIL, _PASSWORD or _USERNAME.');
  }

  if (!config.workspace) {
    throw new Error('Credential fill needs a working directory with .env.agent.local.');
  }

  try {
    const root = await realpath(config.workspace);
    const path = join(root, '.env.agent.local');

    if ((await realpath(path)) !== path) throw new Error('Credential file must not be a symlink.');

    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

    try {
      const stat = await file.stat();

      if (!stat.isFile() || stat.size > 65_536) throw new Error('Invalid credential file.');

      const bytes = Buffer.alloc(65_537);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);

      if (bytesRead > 65_536) throw new Error('Credential file is too large.');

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
      'Local credential unavailable. Supply the requested key in the working directory’s .env.agent.local, or log in manually.',
    );
  }
};

export const credentialKey = str({ pattern: CREDENTIAL_KEY.source });

type CredentialFill = { screen: string; node: string; key: string };

export const fillCredential = async (
  scope: Scope,
  relay: PaneRelay | undefined,
  { screen, node, key }: CredentialFill,
  signal: AbortSignal | undefined,
) => {
  if (relay) throw credentialsRefused(relay);

  assertBrowser(scope.config);

  const pageId = pageOf(screen);
  const value = await credential(scope, key);

  return output(
    scope.privateValues,
    await mutate(scope, pageId, node, 'credential', value, signal),
  );
};

const vaultOf = ({ config }: Scope) => {
  if (!config.vault) {
    throw new Error(
      'Vault logins only work in chats without a project, once Vaultwarden is set up under Connectors.',
    );
  }

  return config.vault;
};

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

const PARAMETERS = obj({
  action: StringEnum(objectKeys(TOOL_CATALOG.vault.actions)),
  search: opt(str({ maxLength: 200, description: 'Words to match in a name, username or site.' })),
  screen: opt(screenParameter),
  node: opt(nodeParameter),
  login: opt(str({ minLength: 1, maxLength: 64, description: 'A login id from logins.' })),
  field: opt(StringEnum(['username', 'password', 'code'] as const)),
  name: opt(str({ minLength: 1, maxLength: 200 })),
  username: opt(str({ minLength: 1, maxLength: 320 })),
});

type Args = Static<typeof PARAMETERS>;

const FIELDS: Record<Args['action'], ReadonlySet<string>> = {
  logins: new Set(['search']),
  fill_login: new Set(['screen', 'node', 'login', 'field']),
  save_login: new Set(['screen', 'node', 'name', 'username']),
};

const listLogins = async (scope: Scope, search: string | undefined) => {
  const query = search?.trim().toLowerCase();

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
};

const fillLogin = async (
  scope: Scope,
  page: string,
  args: Args,
  signal: AbortSignal | undefined,
) => {
  const vault = vaultOf(scope);
  const id = requireField(args.login, 'fill_login', 'login');
  const field: LoginField = requireField(args.field, 'fill_login', 'field');
  const node = requireField(args.node, 'fill_login', 'node');
  const login = (await vault.logins()).find((item) => item.id === id);

  if (!login) throw new Error('Unknown vault login. List them with the logins action.');

  const value = await vault.secret(login.id, field);

  if (field !== 'username') remember(scope.privateValues, value);

  try {
    return output(
      scope.privateValues,
      await mutate(scope, page, node, `login-${field}`, value, signal, { sites: login.sites }),
    );
  } catch (error) {
    if (error instanceof Refused) throw error;

    logFailure(scope.privateValues, 'A login field was not filled', error);
    // oxlint-disable-next-line preserve-caught-error -- The cause can hold a secret; it's logged scrubbed above.
    throw new Error(
      'The login was not filled. It only fills on its own sites over HTTPS: check the page, take a fresh snapshot and pick the matching field.',
    );
  }
};

const saveLogin = async (
  scope: Scope,
  page: string,
  args: Args,
  signal: AbortSignal | undefined,
) => {
  const vault = vaultOf(scope);
  const name = requireField(args.name, 'save_login', 'name');
  const node = requireField(args.node, 'save_login', 'node');

  const url = new URL(
    await withPage(scope.config, page, signal, async (_cdp, opened) => opened.url),
  );

  if (url.protocol !== 'https:' && !isLoopbackHost(url.hostname)) {
    throw new Error('Logins are only saved for sites served over HTTPS.');
  }

  const saved = await vault.saveLogin({
    name,
    site: url.origin,
    ...(args.username ? { username: args.username } : {}),
  });

  remember(scope.privateValues, saved.password);

  try {
    await mutate(scope, page, node, 'new-password', saved.password, signal, {
      sites: [url.hostname.replace(/^www\./, '')],
    });
  } catch (error) {
    logFailure(scope.privateValues, 'A new password field was not filled', error);
    // oxlint-disable-next-line preserve-caught-error -- The cause can hold a secret; it's logged scrubbed above.
    throw new Error(
      `Saved the login as ${name}, but the field wasn't filled. Take a fresh snapshot and fill it with the fill_login action, field password.`,
    );
  }

  return output(scope.privateValues, { saved: name, login: saved.id, filled: 'new password' });
};

const DESCRIPTION = [
  'Sign in to sites with the logins in your Vaultwarden vault and in the collection the owner shares with you, without ever seeing a secret. Pick what to do with `action`; fill_login and save_login work on a field `node`, named as a page snapshot does, like `textbox "Username"`, on your newest browser page or the `screen` you name.',
  '`logins` lists the logins, optionally matching `search`: name, username, the sites each belongs to and whether it makes one-time codes, never passwords.',
  "`fill_login` fills one sign-in field from the `login` id logins gave: its username, its password, or a fresh one-time code as `field`. It fills only on the login's own sites over HTTPS, and the password only into a password field. The value never comes back to you, so submit the form yourself.",
  "`save_login` signs up with a password you never see: it makes a strong one, saves it with `name` and `username` to your vault (in the collection shared with the owner, when one is set) for this page's site, and fills it into the new-password `node`. Fill a confirm field afterwards with fill_login, field password.",
].join(' ');

export type ScopeResolver<S extends Scope> = (
  api: ToolExecutionApi,
  context: Context,
) => Promise<{ scope: S; relay?: PaneRelay }>;

export const vaultTool = (resolve: ScopeResolver<Scope>) =>
  defineTool({
    ...toolRegistration('vault'),
    description: DESCRIPTION,
    parameters: PARAMETERS,
    executionMode: 'sequential',
    execute: async (args, api, context) => {
      const { scope, relay } = await resolve(api, context);

      refuseExtraFields(args.action, args, FIELDS);

      if (args.action === 'logins') return listLogins(scope, args.search);

      if (relay) throw credentialsRefused(relay);

      const signal = context.abortSignal;
      const fill = args.action === 'fill_login' ? fillLogin : saveLogin;

      return inTurn(
        api,
        args.screen,
        async () => pageScreen(await newestPage(scope.config, signal)),
        (screen) => fill(scope, pageOf(screen), args, signal),
      );
    },
  });
