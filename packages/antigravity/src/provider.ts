import { mkdirSync } from 'node:fs';

import type { Provider, ProviderAuthInteraction } from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import {
  AntigravityAcpConnection,
  type AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import {
  KEYCHAIN_ACCOUNT,
  KEYCHAIN_SERVICE,
} from 'pi-antigravity-acp-provider/src/acp/credential-storage.ts';
import { sessionModes } from 'pi-antigravity-acp-provider/src/acp/session-state.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';
import { ensureAntigravityAcpReady } from 'pi-antigravity-acp-provider/src/acp/setup.ts';
import { modelForAcpStream, resolveAcpModelId } from 'pi-antigravity-acp-provider/src/models.ts';
import { createAntigravityProvider as createPackageProvider } from 'pi-antigravity-acp-provider/src/provider.ts';
import { AntigravityRuntime } from 'pi-antigravity-acp-provider/src/runtime.ts';

import { offeredModes } from './modes';
import { relayRequest } from './relay';
import { WORK_FOLDER } from './turn';

const logger = getLogger(['visor', 'antigravity']);

// Antigravity runs commands in a chat, so it gets a toolchain's environment, as a chat's shell does,
// and Google's login and network settings, not the backend's credentials or overrides. The package
// runs its supervisor script with $NODE, which Bun runs as it is.
const AGENT_ENVIRONMENT = [
  /^(PATH|HOME|TMPDIR|LANG|LC_[A-Z]+|USER|LOGNAME|SHELL|TERM|TZ)$/,
  /^GIT_CONFIG_(GLOBAL|SYSTEM|NOSYSTEM)$/,
  /^(SSL_CERT_FILE|SSL_CERT_DIR|NIX_SSL_CERT_FILE|GEMINI_HOME|AGY_ACP_BIN|XDG_[A-Z_]+)$/,
  /^(HTTPS?|ALL|NO)_PROXY$/i,
];

const agentEnvironment = (env: NodeJS.ProcessEnv = process.env) => ({
  ...Object.fromEntries(
    Object.entries(env).filter(([name]) => AGENT_ENVIRONMENT.some((allowed) => allowed.test(name))),
  ),
  NODE: process.execPath,
});

export const connectAntigravity = (options: AntigravityConnectionOptions) =>
  new AntigravityAcpConnection({ ...options, env: agentEnvironment(options.env ?? process.env) });

// Sign-in, model lists and usage need no chat's folder, and agy leaves files in a session's.
class WorkFolderConnection extends AntigravityAcpConnection {
  override async newSession(...[, ...rest]: Parameters<AntigravityAcpConnection['newSession']>) {
    const session = await super.newSession(WORK_FOLDER, ...rest);
    const modes = sessionModes(session);

    if (modes) offeredModes.set(modes.availableModes.map(({ id, name }) => ({ id, name })));

    return session;
  }
}

const connectInWorkFolder = (options: AntigravityConnectionOptions) => {
  mkdirSync(WORK_FOLDER, { recursive: true, mode: 0o700 });

  return new WorkFolderConnection({
    ...options,
    env: { NODE: process.execPath, ...(options.env ?? process.env) },
  });
};

// The package's only sign-in switch. Manual sign-in shows Google's link, which works when the
// browser isn't beside the backend; an owner's own setting wins.
process.env.PI_ANTIGRAVITY_ACP_OAUTH_MODE ??= 'manual';

/** The sessions Antigravity keeps for each chat. */
export const antigravitySessions = new AcpSessionStore();

// Passing a connection turns off the package's own server install, so sign-in and model
// refreshes install it below.
const { provider, runtime } = createPackageProvider(
  new AntigravityRuntime(connectInWorkFolder, 'default', antigravitySessions),
);

export const antigravityRuntime = runtime;

const installed = (interaction: ProviderAuthInteraction) =>
  ensureAntigravityAcpReady((message) => interaction.notify({ type: 'progress', message }));

const { oauth, apiKey } = provider.auth;

if (!oauth || !apiKey?.login)
  throw new Error('The Antigravity provider no longer signs in by account and by key.');

const loginWithKey = apiKey.login;

const relay = relayRequest(antigravitySessions, (model, options) =>
  resolveAcpModelId(modelForAcpStream(model, provider.getModels()), options?.reasoning),
);

export const antigravityProvider: Provider<'antigravity-acp'> = {
  ...provider,
  // Google lets a personal sign-in run Gemini models here, whatever else its server lists.
  getModels: () => provider.getModels().filter(({ id }) => id.startsWith('gemini-')),
  auth: {
    ...provider.auth,
    oauth: {
      ...oauth,
      login: async (interaction, options) => {
        await installed(interaction);

        return oauth.login(interaction, options);
      },
    },
    apiKey: {
      ...apiKey,
      login: async (interaction) => {
        await installed(interaction);

        return loginWithKey(interaction);
      },
    },
  },
  stream: relay,
  streamSimple: relay,
  refreshModels: async (context) => {
    if (context.allowNetwork && context.credential)
      await ensureAntigravityAcpReady().catch((error: unknown) => {
        logger.warn("The Antigravity server couldn't be updated: {error}", { error });
      });

    return provider.refreshModels?.(context);
  },
};

const KEYCHAIN_TOOL = '/usr/bin/security';

// The server keeps its login in the macOS Keychain, which its own logout leaves behind.
export const signOutAntigravity = async () => {
  await runtime.logout();

  if (process.platform !== 'darwin') return;

  await Bun.spawn(
    [KEYCHAIN_TOOL, 'delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT],
    { stdio: ['ignore', 'ignore', 'ignore'], timeout: 10_000 },
  ).exited;
};
