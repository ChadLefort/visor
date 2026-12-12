import type { Model, Provider } from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import type { AntigravityConnectionOptions } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import {
  FALLBACK_MODELS,
  modelForAcpStream,
  PROVIDER_ID,
  resolveAcpModelId,
  restoreModels,
} from 'pi-antigravity-acp-provider/src/models.ts';

import { relayRequest } from './relay';

const logger = getLogger(['visor', 'antigravity']);

// Allowlist toolchain and Google login/proxy env vars; package supervisor runs via $NODE (Bun).
const AGENT_ENVIRONMENT = [
  /^(PATH|HOME|TMPDIR|LANG|LC_[A-Z]+|USER|LOGNAME|SHELL|TERM|TZ)$/,
  /^GIT_CONFIG_(GLOBAL|SYSTEM|NOSYSTEM)$/,
  /^(SSL_CERT_FILE|SSL_CERT_DIR|NIX_SSL_CERT_FILE|GEMINI_HOME|AGY_ACP_BIN|XDG_[A-Z_]+)$/,
  /^(HTTPS?|ALL|NO)_PROXY$/i,
];

// What the package itself set for a server, like the capture helper its sign-in runs in place of
// a browser, is kept; of the backend's own environment only the allowed names are.
export const agentEnvironment = (env: NodeJS.ProcessEnv = process.env) => ({
  ...Object.fromEntries(
    Object.entries(env).filter(
      ([name, value]) =>
        process.env[name] !== value || AGENT_ENVIRONMENT.some((allowed) => allowed.test(name)),
    ),
  ),
  NODE: bunExecutable(),
  // oxlint-disable-next-line visor/comments
  // agy 1.5.2's bundled google-genai warns on every start, which would read as a failed start's reason.
  PYTHONWARNINGS: 'ignore::SyntaxWarning',
});

// oxlint-disable-next-line visor/comments
// agy 1.5.2 loads its ~180 MB bundle before it answers `initialize`: 17 s cold on an idle Mac
// against the package's 30 s default, which a busy one runs past.
const INITIALIZE_TIMEOUT_MS = 120_000;

const connectionOptions = (options: AntigravityConnectionOptions) => ({
  initializeTimeoutMs: INITIALIZE_TIMEOUT_MS,
  ...options,
  env: agentEnvironment(options.env),
});

const createBackend = async () => {
  const [
    { AntigravityAcpConnection },
    { KEYCHAIN_ACCOUNT, KEYCHAIN_SERVICE, providerAcpEnvironment },
    { AntigravityAcpError },
    { AcpSessionStore },
    { ensureAntigravityAcpReady },
    { createAntigravityProvider: createPackageProvider },
    { AntigravityRuntime },
    { ensureWorkDirectory, WORK_DIRECTORY },
  ] = await Promise.all([
    import('pi-antigravity-acp-provider/src/acp/connection.ts'),
    import('pi-antigravity-acp-provider/src/acp/credential-storage.ts'),
    import('pi-antigravity-acp-provider/src/acp/errors.ts'),
    import('pi-antigravity-acp-provider/src/acp/session-store.ts'),
    import('pi-antigravity-acp-provider/src/acp/setup.ts'),
    import('pi-antigravity-acp-provider/src/provider.ts'),
    import('pi-antigravity-acp-provider/src/runtime.ts'),
    import('./turn'),
  ]);

  // oxlint-disable-next-line visor/comments
  // The package's timeout carries the server's last stderr lines, which say nothing to the owner.
  class StartingConnection extends AntigravityAcpConnection {
    override async initialize(signal?: AbortSignal) {
      try {
        return await super.initialize(signal);
      } catch (error) {
        if (!(error instanceof AntigravityAcpError) || error.code !== 'timeout') throw error;

        logger.warning("The Antigravity server didn't start: {error}", { error });

        throw new AntigravityAcpError(
          'timeout',
          "Antigravity's server didn't start within two minutes. Try again; Visor's log has its output.",
          { cause: error },
        );
      }
    }
  }

  // oxlint-disable-next-line visor/comments
  // agy writes files into a session's directory, so metadata calls use a dedicated scratch directory.
  class WorkDirectoryConnection extends StartingConnection {
    override newSession(
      ...[, ...rest]: Parameters<typeof AntigravityAcpConnection.prototype.newSession>
    ) {
      return super.newSession(WORK_DIRECTORY, ...rest);
    }
  }

  const connect = (options: AntigravityConnectionOptions) =>
    new StartingConnection(
      connectionOptions({ ...options, env: providerAcpEnvironment(options.env) }),
    );

  const connectInWorkDirectory = (options: AntigravityConnectionOptions) => {
    ensureWorkDirectory();

    return new WorkDirectoryConnection({ ...connectionOptions(options), cwd: WORK_DIRECTORY });
  };

  const sessions = new AcpSessionStore();

  // Custom connect disables the package's auto-install, so login and refreshModels call ensureAntigravityAcpReady.
  const { provider, runtime } = createPackageProvider(
    new AntigravityRuntime(connectInWorkDirectory, 'default', sessions),
  );

  const { oauth } = provider.auth;

  if (!oauth) throw new Error('The Antigravity provider no longer signs in by account.');

  return {
    provider,
    oauth,
    runtime,
    sessions,
    connect,
    ensureReady: ensureAntigravityAcpReady,
    keychain: { service: KEYCHAIN_SERVICE, account: KEYCHAIN_ACCOUNT },
  };
};

let backend: ReturnType<typeof createBackend> | undefined;

export const loadAntigravityBackend = () =>
  (backend ??= createBackend().catch((error: unknown) => {
    backend = undefined;
    throw error;
  }));

let models: readonly Model<'antigravity-acp'>[] = [...FALLBACK_MODELS];

const relay = relayRequest((model, options) =>
  resolveAcpModelId(modelForAcpStream(model, models), options?.reasoning),
);

export const antigravityProvider: Provider<'antigravity-acp'> = {
  id: PROVIDER_ID,
  name: 'Google Antigravity (ACP)',
  // Personal Google sign-ins are restricted to Gemini models even if the server lists others.
  getModels: () => models.filter(({ id }) => id.startsWith('gemini-')),
  auth: {
    oauth: {
      name: 'Google Antigravity (ACP)',
      loginLabel: 'Sign in with Google',
      login: async (interaction, options) => {
        const { ensureReady, oauth } = await loadAntigravityBackend();

        await ensureReady((message) => interaction.notify({ type: 'progress', message }));

        return oauth.login(interaction, options);
      },
      refresh: async (credential) => credential,
      toAuth: async (credential) => (await loadAntigravityBackend()).oauth.toAuth(credential),
    },
  },
  stream: relay,
  streamSimple: relay,
  refreshModels: async (context) => {
    if (!context.allowNetwork) {
      const restored = restoreModels(context.stored?.models ?? []);

      if (restored.length === 0) return;

      await context.publish({
        update: () => {
          models = restored;
        },
      });

      return;
    }

    const { ensureReady, provider } = await loadAntigravityBackend();

    if (context.credential) {
      await ensureReady().catch((error: unknown) => {
        logger.warn("The Antigravity server couldn't be updated: {error}", { error });
      });
    }

    await provider.refreshModels?.({
      ...context,
      publish: (publication) =>
        context.publish({
          ...publication,
          update: () => {
            publication.update?.();
            models = provider.getModels();
          },
        }),
    });
  },
};

const KEYCHAIN_TOOL = '/usr/bin/security';

// The agy server leaves its macOS Keychain entry behind on logout.
export const signOutAntigravity = async () => {
  const { runtime, keychain } = await loadAntigravityBackend();

  await runtime.logout();

  if (process.platform !== 'darwin') return;

  await Bun.spawn(
    [KEYCHAIN_TOOL, 'delete-generic-password', '-s', keychain.service, '-a', keychain.account],
    { stdio: ['ignore', 'ignore', 'ignore'], timeout: 10_000 },
  ).exited;
};
