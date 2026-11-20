import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Model } from '@earendil-works/pi-ai';
import type { EventBus, ExtensionContext, ExtensionFactory } from '@earendil-works/pi-coding-agent';
import { isRecord } from '@visor/shared/json-shape';
import type { PiUsageFamily, ProviderUsageLimitAmount } from '@visor/shared/models/provider-usage';
import { PI_USAGE_FAMILIES } from '@visor/shared/models/provider-usage';

import type { ProviderResult } from '../types';
import { requestUsage } from './client';
import { type PiSignIn, toExtraUsage, toProviderResult } from './report';

/**
 * The model the usage session reports as selected, from a provider no usage reader knows, so
 * pi-usage reads only the providers it's asked about and never starts a status read of its own.
 * Nothing is ever sent to it.
 */
const NO_MODEL: Model<'openai-completions'> = {
  id: 'usage',
  name: 'Usage',
  api: 'openai-completions',
  provider: 'visor-usage',
  baseUrl: 'http://127.0.0.1:9',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1,
  maxTokens: 1,
};

// The usage endpoints pi-usage reads and the sign-in it refreshes, which may never redirect.
const USAGE_HOSTS = new Set([
  'chatgpt.com',
  'auth.openai.com',
  'api.anthropic.com',
  'api.github.com',
  'openrouter.ai',
  'api.deepseek.com',
  'api.fireworks.ai',
  'ai-gateway.vercel.sh',
  'api.baseten.co',
  'opencode.ai',
  'api.commandcode.ai',
  'api.kimi.com',
  'api.minimax.io',
  'api.minimaxi.com',
  'api.moonshot.ai',
  'api.moonshot.cn',
  'cli-chat-proxy.grok.com',
  'api.z.ai',
  'open.bigmodel.cn',
]);

const hostOf = (input: Parameters<typeof fetch>[0]) => {
  try {
    return new URL(input instanceof Request ? input.url : String(input)).hostname;
  } catch {
    return '';
  }
};

// pi-usage refuses a redirected answer only after following it, so a usage request never follows one.
const refuseRedirects = () => {
  const original = globalThis.fetch;

  globalThis.fetch = Object.assign(
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
      original(
        input,
        USAGE_HOSTS.has(hostOf(input)) && !init?.redirect ? { ...init, redirect: 'error' } : init,
      ),
    original,
  );
};

type Session = { events: EventBus; context: ExtensionContext };

/** What pi-usage can tell visor, through one Pi session that only reads usage. */
type UsageHost = {
  /** One provider's account, freshly read, or null when it has none pi-usage can read. */
  query: (family: PiUsageFamily, signal: AbortSignal) => Promise<ProviderResult | null>;
  /** The providers with a credential in Pi, which may have usage to read. */
  signedIn: () => PiUsageFamily[];
  /**
   * Pi's Anthropic sign-in, refreshed by Pi when it's about to expire, or what's wrong with it.
   * An API key has no plan usage, so it reads as none.
   */
  anthropicToken: () => Promise<{ token: string } | 'sign-in-required' | null>;
  /** Claude extra usage on Pi's Anthropic sign-in, as pi-usage reads it, or null without it. */
  extraUsage: (signal: AbortSignal) => Promise<ProviderUsageLimitAmount | null>;
  close: () => Promise<void>;
};

const signInOf = (
  context: ExtensionContext,
  family: string,
  stored: (id: string) => { type?: string } | undefined,
): PiSignIn => {
  if (stored(family)?.type === 'oauth') return 'oauth';

  return context.modelRegistry.getProviderAuthStatus(family).configured ? 'key' : null;
};

const bearer = (auth: { apiKey?: string; headers?: Record<string, string | null> }) =>
  /^Bearer (.+)$/.exec(auth.headers?.Authorization ?? '')?.[1] ?? auth.apiKey;

// pi-usage reads Claude extra usage only once it's switched on in its settings, which Visor does
// for an owner who hasn't chosen either way, since it's how a work Anthropic account is billed.
const enableExtraUsage = async () => {
  const { createUsageSettingsRuntime } = await import('@narumitw/pi-usage/dist/index');
  const settings = createUsageSettingsRuntime();
  const state: unknown = await settings.reload(undefined);

  if (!isRecord(state) || state.kind === 'invalid') return;

  if (isRecord(state.document) && Object.hasOwn(state.document, 'anthropicExtraUsage')) return;

  await settings.update({ anthropicExtraUsage: true }, undefined);
  await settings.flush();
};

// A Pi session with only pi-usage and the listener that talks to it: no tools, skills, context
// files or the owner's other extensions, in a folder of its own, and never prompted.
const startSession = async (folder: string): Promise<Session & { close: () => void }> => {
  const pi = await import('@earendil-works/pi-coding-agent');
  const { default: piUsage } = await import('@narumitw/pi-usage/dist/index');
  let events: EventBus | undefined;
  let context: ExtensionContext | undefined;

  const listener: ExtensionFactory = (api) => {
    events = api.events;
    api.on('session_start', (_event, ctx) => {
      context = ctx;
    });
  };

  const settingsManager = pi.SettingsManager.inMemory();

  const resourceLoader = new pi.DefaultResourceLoader({
    cwd: folder,
    agentDir: pi.getAgentDir(),
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    extensionFactories: [
      { name: 'pi-usage', factory: piUsage },
      { name: 'visor-usage', factory: listener },
    ],
  });

  await resourceLoader.reload();

  const { session } = await pi.createAgentSession({
    cwd: folder,
    resourceLoader,
    settingsManager,
    sessionManager: pi.SessionManager.inMemory(folder),
    noTools: 'all',
    model: NO_MODEL,
  });

  await session.bindExtensions({ mode: 'print' });

  if (!events || !context) throw new Error('pi-usage did not start.');

  return { events, context, close: () => session.dispose() };
};

const createHost = async (): Promise<UsageHost> => {
  // A standalone visor can't load Pi's sign-in flows from files, so they're bundled in.
  const { registerBunOAuthFlows } = await import('@earendil-works/pi-ai/bun-oauth');
  const pi = await import('@earendil-works/pi-coding-agent');
  const { readStoredCredential } = pi;

  // Pi reads its credentials file without checking it: a FIFO in its place would block for good.
  const credentials = await stat(join(pi.getAgentDir(), 'auth.json')).catch(() => undefined);

  if (credentials && !credentials.isFile()) throw new Error("Pi's credentials aren't a file.");

  registerBunOAuthFlows();
  refuseRedirects();
  await enableExtraUsage();

  const folder = await mkdtemp(join(tmpdir(), 'visor-usage-'));

  const { events, context, close } = await startSession(folder).catch(async (error: unknown) => {
    await rm(folder, { recursive: true, force: true });

    throw error;
  });

  const { sessionManager, modelRegistry } = context;

  const ask = (providerId: string, signal: AbortSignal) =>
    requestUsage(
      events,
      'usage:query:v1',
      {
        session: sessionManager,
        sessionId: sessionManager.getSessionId(),
        providerId,
        refresh: true,
      },
      signal,
    );

  return {
    query: async (family, signal) =>
      toProviderResult(
        family,
        await ask(family, signal),
        signInOf(context, family, readStoredCredential),
      ),
    extraUsage: async (signal) => toExtraUsage(await ask('anthropic', signal)),
    signedIn: () =>
      PI_USAGE_FAMILIES.filter((family) => signInOf(context, family, readStoredCredential)),
    anthropicToken: async () => {
      if (readStoredCredential('anthropic')?.type !== 'oauth') return null;

      try {
        const result = await modelRegistry.getProviderAuth('anthropic');
        const token = result && bearer(result.auth);

        return token ? { token } : null;
      } catch {
        // Pi keeps a sign-in whose refresh was turned down, so it has to be signed in again.
        return 'sign-in-required';
      }
    },
    close: async () => {
      close();
      await rm(folder, { recursive: true, force: true });
    },
  };
};

let host: Promise<UsageHost> | undefined;

/** Ends the usage session, if one started, and removes its folder. */
export const closeUsageHost = async () => {
  const started = host;

  host = undefined;

  await started?.then((current) => current.close()).catch(() => undefined);
};

/** The process's one usage session, started on first use. */
export const usageHost = () => {
  host ??= createHost().catch((error: unknown) => {
    // A start that failed is tried again by the next read.
    host = undefined;

    throw error;
  });

  return host;
};
