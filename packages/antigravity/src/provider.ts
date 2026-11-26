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
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';
import { ensureAntigravityAcpReady } from 'pi-antigravity-acp-provider/src/acp/setup.ts';
import { modelForAcpStream, resolveAcpModelId } from 'pi-antigravity-acp-provider/src/models.ts';
import { createAntigravityProvider as createPackageProvider } from 'pi-antigravity-acp-provider/src/provider.ts';
import { AntigravityRuntime } from 'pi-antigravity-acp-provider/src/runtime.ts';

import { relayRequest } from './relay';
import { ensureWorkFolder, WORK_FOLDER } from './turn';

const logger = getLogger(['visor', 'antigravity']);

// Allowlist toolchain and Google login/proxy env vars; package supervisor runs via $NODE (Bun).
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

// agy writes files into a session's folder, so metadata calls use a dedicated scratch folder.
class WorkFolderConnection extends AntigravityAcpConnection {
  override newSession(...[, ...rest]: Parameters<AntigravityAcpConnection['newSession']>) {
    return super.newSession(WORK_FOLDER, ...rest);
  }
}

const connectInWorkFolder = (options: AntigravityConnectionOptions) => {
  ensureWorkFolder();

  return new WorkFolderConnection({
    ...options,
    env: { NODE: process.execPath, ...(options.env ?? process.env) },
  });
};

// Manual OAuth prints Google's link so headless/remote backends work when no local browser opens.
process.env.PI_ANTIGRAVITY_ACP_OAUTH_MODE ??= 'manual';

export const antigravitySessions = new AcpSessionStore();

// Custom connect disables the package's auto-install, so login and refreshModels call ensureAntigravityAcpReady.
const { provider, runtime } = createPackageProvider(
  new AntigravityRuntime(connectInWorkFolder, 'default', antigravitySessions),
);

export const antigravityRuntime = runtime;

const installed = (interaction: ProviderAuthInteraction) =>
  ensureAntigravityAcpReady((message) => interaction.notify({ type: 'progress', message }));

const { oauth, apiKey: _apiKey, ...auth } = provider.auth;

if (!oauth) throw new Error('The Antigravity provider no longer signs in by account.');

const relay = relayRequest((model, options) =>
  resolveAcpModelId(modelForAcpStream(model, provider.getModels()), options?.reasoning),
);

export const antigravityProvider: Provider<'antigravity-acp'> = {
  ...provider,
  // Personal Google sign-ins are restricted to Gemini models even if the server lists others.
  getModels: () => provider.getModels().filter(({ id }) => id.startsWith('gemini-')),
  auth: {
    ...auth,
    oauth: {
      ...oauth,
      login: async (interaction, options) => {
        await installed(interaction);

        return oauth.login(interaction, options);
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

// The agy server leaves its macOS Keychain entry behind on logout.
export const signOutAntigravity = async () => {
  await runtime.logout();

  if (process.platform !== 'darwin') return;

  await Bun.spawn(
    [KEYCHAIN_TOOL, 'delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT],
    { stdio: ['ignore', 'ignore', 'ignore'], timeout: 10_000 },
  ).exited;
};
