import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type CredentialStore,
  lazyStream,
  normalizeContext,
  type Provider,
  type ProviderAuthInteraction,
  type TranscriptContext,
} from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import {
  AntigravityAcpConnection,
  type AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import {
  KEYCHAIN_ACCOUNT,
  KEYCHAIN_SERVICE,
} from 'pi-antigravity-acp-provider/src/acp/credential-storage.ts';
import { AntigravityAcpError } from 'pi-antigravity-acp-provider/src/acp/errors.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';
import { ensureAntigravityAcpReady } from 'pi-antigravity-acp-provider/src/acp/setup.ts';
import { createAntigravityProvider } from 'pi-antigravity-acp-provider/src/provider.ts';
import {
  AntigravityRuntime,
  MANAGED_AUTH_MARKER,
} from 'pi-antigravity-acp-provider/src/runtime.ts';

import { createDiscoveryCredentials } from '../discovery-storage';
import { answerPermission } from './permissions';
import { quotaAccount } from './quota';

const logger = getLogger(['visor', 'models', 'antigravity']);

// The package starts its server through a supervisor script that looks for Node on the PATH. Visor
// runs its JavaScript with the Bun it ships, which runs that script as it is, so no Node is needed.
const connect = (options: AntigravityConnectionOptions) =>
  new AntigravityAcpConnection({
    ...options,
    env: { NODE: process.execPath, ...(options.env ?? process.env) },
    handlers: { ...options.handlers, onPermission: answerPermission },
  });

// Antigravity's server writes skills/system/run-workflow/SKILL.md into the folder each session
// works in (agy 1.5.2), so its sessions work in a folder of Visor's, never a project or the app.
const workFolder = () => {
  const folder = join(tmpdir(), 'visor-antigravity');

  mkdirSync(folder, { recursive: true, mode: 0o700 });

  return folder;
};

// Antigravity's own prompt offers its built-in tools, and Gemini reaches for its own web search
// first. Told they're refused, it uses Visor's, which the package names with a pi_ prefix.
const OWN_TOOLS_NOTE =
  "Your own built-in tools are turned off here, and every request to use one is refused. Do all your work with the tools whose names start with pi_: they are this app's, including its web search and web fetch when they're listed.";

// The package joins every system message into one prompt, so this one adds to Visor's.
const withToolsNote = ({ messages }: TranscriptContext) =>
  normalizeContext({
    messages: [...messages, { role: 'system', content: OWN_TOOLS_NOTE, timestamp: 0 }],
  });

// The permission mode is never "yolo": a request for one of Antigravity's own tools that needs
// asking is refused here, so its work goes through Visor's tools with their guards. Passing a
// connection to the package also turns off its own install of the server, so the sign-ins, the
// streams and the model refreshes do it.
const { provider, runtime } = createAntigravityProvider(
  new AntigravityRuntime(connect, 'default', new AcpSessionStore(), { cwd: workFolder() }),
);

const installed = (interaction: ProviderAuthInteraction) =>
  ensureAntigravityAcpReady((message) => interaction.notify({ type: 'progress', message }));

const { oauth, apiKey } = provider.auth;

if (!oauth || !apiKey?.login)
  throw new Error('The Antigravity provider no longer signs in by account and by key.');

const loginWithKey = apiKey.login;

/**
 * Google Antigravity, through Google's own server over ACP. The server is downloaded when someone
 * signs in, and kept up to date as it streams and as the models refresh.
 */
export const antigravityProvider: Provider<'antigravity-acp'> = {
  ...provider,
  auth: {
    ...provider.auth,
    oauth: {
      ...oauth,
      login: async (interaction, options) => {
        await installed(interaction);

        // The package reads this variable to show Google's page as a link and ask for the page the
        // browser ends on, which works wherever the owner is, not only when a browser opens beside
        // the backend. An owner's own setting wins.
        process.env.PI_ANTIGRAVITY_ACP_OAUTH_MODE ??= 'manual';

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

/** Whether the owner signed in to Antigravity here, which is the only reason to start its server. */
export const hasAntigravityLogin = async (
  store: Pick<CredentialStore, 'list'> = createDiscoveryCredentials(),
) => {
  try {
    return (await store.list()).some(
      ({ providerId, type }) => providerId === antigravityProvider.id && type === 'oauth',
    );
  } catch {
    // Credentials that can't be read leave Antigravity unread, as if not signed in.
    return false;
  }
};

/** Antigravity's limits, read by the server's own `/usage`, which spends no quota. */
export const readAntigravityUsage = async (
  signal: AbortSignal,
): Promise<ProviderUsageAccount | null> => {
  if (!(await hasAntigravityLogin())) return null;

  try {
    return quotaAccount(await runtime.quota(MANAGED_AUTH_MARKER, signal), new Date());
  } catch (error) {
    if (!(error instanceof AntigravityAcpError) || error.code !== 'auth') throw error;

    return {
      ...quotaAccount({ at: Date.now(), groups: [] }, new Date()),
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
    };
  }
};

const KEYCHAIN_TOOL = '/usr/bin/security';

/**
 * Ends Antigravity's own login: its running servers, saved sessions and token file, and on a Mac the
 * Keychain item the server keeps the login in, so signing in again asks Google again. A Keychain
 * that won't answer in time leaves the item, which the next sign-in reuses.
 */
export const signOutAntigravity = async () => {
  await runtime.logout();

  if (process.platform !== 'darwin') return;

  await Bun.spawn(
    [KEYCHAIN_TOOL, 'delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT],
    { stdio: ['ignore', 'ignore', 'ignore'], timeout: 10_000 },
  ).exited;
};
