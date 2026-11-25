import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  lazyStream,
  normalizeContext,
  type Provider,
  type ProviderAuthInteraction,
  type TranscriptContext,
} from '@earendil-works/pi-ai';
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
import { createAntigravityProvider as createPackageProvider } from 'pi-antigravity-acp-provider/src/provider.ts';
import { AntigravityRuntime } from 'pi-antigravity-acp-provider/src/runtime.ts';

import { answerPermission } from './permissions';

const logger = getLogger(['visor', 'antigravity']);

// agy 1.5.2 writes skills/system/run-workflow/SKILL.md into each session's folder.
const WORK_FOLDER = join(tmpdir(), 'visor-antigravity');

class WorkFolderConnection extends AntigravityAcpConnection {
  override newSession(...[, ...rest]: Parameters<AntigravityAcpConnection['newSession']>) {
    return super.newSession(WORK_FOLDER, ...rest);
  }

  override loadSession(...[id, , ...rest]: Parameters<AntigravityAcpConnection['loadSession']>) {
    return super.loadSession(id, WORK_FOLDER, ...rest);
  }

  override resumeSession(
    ...[id, , ...rest]: Parameters<AntigravityAcpConnection['resumeSession']>
  ) {
    return super.resumeSession(id, WORK_FOLDER, ...rest);
  }
}

// The package runs its supervisor script with $NODE, which Bun runs as it is.
const connect = (options: AntigravityConnectionOptions) => {
  mkdirSync(WORK_FOLDER, { recursive: true, mode: 0o700 });

  return new WorkFolderConnection({
    ...options,
    env: { NODE: process.execPath, ...(options.env ?? process.env) },
    handlers: { ...options.handlers, onPermission: answerPermission },
  });
};

// The package's only sign-in switch. Manual sign-in shows Google's link, which works when the
// browser isn't beside the backend; an owner's own setting wins.
process.env.PI_ANTIGRAVITY_ACP_OAUTH_MODE ??= 'manual';

// Gemini reaches for Antigravity's own web search first unless told it's refused.
const OWN_TOOLS_NOTE =
  "Your own built-in tools are turned off here, and every request to use one is refused. Do all your work with the tools whose names start with pi_: they are this app's, including its web search and web fetch when they're listed.";

const withToolsNote = ({ messages }: TranscriptContext) =>
  normalizeContext({
    messages: [...messages, { role: 'system', content: OWN_TOOLS_NOTE, timestamp: 0 }],
  });

// Passing a connection turns off the package's own server install, so sign-in, streams and model
// refreshes install it below.
const { provider, runtime } = createPackageProvider(
  new AntigravityRuntime(connect, 'default', new AcpSessionStore(), { toolActivityMode: 'off' }),
);

export const antigravityRuntime = runtime;

const installed = (interaction: ProviderAuthInteraction) =>
  ensureAntigravityAcpReady((message) => interaction.notify({ type: 'progress', message }));

const { oauth, apiKey } = provider.auth;

if (!oauth || !apiKey?.login)
  throw new Error('The Antigravity provider no longer signs in by account and by key.');

const loginWithKey = apiKey.login;

export const antigravityProvider: Provider<'antigravity-acp'> = {
  ...provider,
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
  stream: (model, context, options) =>
    lazyStream(
      model,
      async () => {
        await ensureAntigravityAcpReady();

        return provider.stream(model, withToolsNote(context), options);
      },
      undefined,
      options?.signal,
    ),
  streamSimple: (model, context, options) =>
    lazyStream(
      model,
      async () => {
        await ensureAntigravityAcpReady();

        return provider.streamSimple(model, withToolsNote(context), options);
      },
      undefined,
      options?.signal,
    ),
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
