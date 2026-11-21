import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Model } from '@earendil-works/pi-ai';
import type { EventBus, ExtensionContext, ExtensionFactory } from '@earendil-works/pi-coding-agent';
import { isRecord } from '@visor/shared/json-shape';
import type { PiUsageFamily, ProviderUsageLimitAmount } from '@visor/shared/models/provider-usage';
import { PI_USAGE_FAMILIES } from '@visor/shared/models/provider-usage';

import type { ProviderResult } from '../types';
import { requestUsage } from './client';
import { type AuthProblem, type PiSignIn, toExtraUsage, toProviderResult } from './report';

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

// The usage session's own requests, pi-usage's and Pi's token refreshes for it, run inside this;
// nothing else in the process does.
const reading = new AsyncLocalStorage<true>();

const ANTHROPIC_USAGE = 'https://api.anthropic.com/api/oauth/usage';

// How long Anthropic's usage answer serves both the plan windows and extra usage. The endpoint is
// rate limited, so one refresh reads it once.
const SHARE_MS = 30_000;

type Shared = { at: number; status: number; statusText: string; headers: Headers; body: string };

const urlOf = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request ? input.url : String(input);

const authorizationOf = (init?: Parameters<typeof fetch>[1]) =>
  new Headers(init?.headers).get('authorization') ?? '';

const replay = ({ status, statusText, headers, body }: Shared) =>
  new Response(body, { status, statusText, headers });

/**
 * Wraps fetch for the usage session alone: its requests never follow a redirect, since pi-usage
 * refuses one only after following it, and Anthropic's usage answer is shared for a moment.
 */
const sessionFetch = (original: typeof fetch) => {
  const shared = new Map<string, Shared>();

  return async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (!reading.getStore()) return original(input, init);

    const url = urlOf(input);

    const request =
      USAGE_HOSTS.has(hostOf(input)) && !init?.redirect
        ? { ...init, redirect: 'error' as const }
        : init;

    const key = url === ANTHROPIC_USAGE ? authorizationOf(init) : '';
    const kept = key ? shared.get(key) : undefined;

    if (kept && Date.now() - kept.at < SHARE_MS) return replay(kept);

    const response = await original(input, request);

    if (!key || !response.ok) return response;

    const answer = {
      at: Date.now(),
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
      body: await response.text(),
    };

    shared.clear();
    shared.set(key, answer);

    return replay(answer);
  };
};

let patched = false;

const patchFetch = () => {
  if (patched) return;

  patched = true;
  globalThis.fetch = Object.assign(sessionFetch(globalThis.fetch), globalThis.fetch);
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
  anthropicToken: () => Promise<{ token: string } | 'sign-in-required' | 'unreachable' | null>;
  /** Runs a read as one of the session's own, so it shares Anthropic's usage answer. */
  run: <T>(read: () => Promise<T>) => Promise<T>;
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

// What a token endpoint says when it turns a sign-in down for good, rather than failing for now.
const DEFINITE = /invalid_grant|invalid_client|unauthori[sz]ed|revoked|\b40[013]\b/i;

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

const isDefinite = (error: unknown) =>
  DEFINITE.test(error instanceof Error ? error.message : String(error));

/**
 * Readies the process for the usage session: Pi's sign-in flows, the session's fetch and pi-usage's
 * settings. The folder the session runs in.
 */
const prepare = async () => {
  // A standalone visor can't load Pi's sign-in flows from files, so they're bundled in.
  const { registerBunOAuthFlows } = await import('@earendil-works/pi-ai/bun-oauth');
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');

  // Pi reads its credentials file without checking it: a FIFO in its place would block for good.
  const credentials = await stat(join(getAgentDir(), 'auth.json')).catch(() => undefined);

  if (credentials && !credentials.isFile()) throw new Error("Pi's credentials aren't a file.");

  registerBunOAuthFlows();
  patchFetch();
  await enableExtraUsage();

  // The in-memory session writes nothing, so every visor shares one empty folder and none is left
  // behind, however the process ends.
  const folder = join(tmpdir(), 'visor-usage');

  await mkdir(folder, { recursive: true });

  return folder;
};

/** How Pi's sign-ins stand when a provider's usage can't be read with them. */
const createSignIns = (
  modelRegistry: ExtensionContext['modelRegistry'],
  stored: (id: string) => { type?: string } | undefined,
) => ({
  /** Whether a provider's sign-in has to be renewed, or only couldn't be read just now. */
  problem: async (family: string): Promise<AuthProblem | undefined> => {
    try {
      await reading.run(true, () => modelRegistry.getProviderAuth(family));

      return undefined;
    } catch (error) {
      return isDefinite(error) ? 'sign-in' : 'transient';
    }
  },
  anthropicToken: async (): ReturnType<UsageHost['anthropicToken']> => {
    if (stored('anthropic')?.type !== 'oauth') return null;

    try {
      const result = await reading.run(true, () => modelRegistry.getProviderAuth('anthropic'));
      const token = result && bearer(result.auth);

      return token ? { token } : null;
    } catch (error) {
      // Pi keeps a sign-in whose refresh was turned down, so it has to be signed in again; one
      // it couldn't refresh just now is only out of date.
      return isDefinite(error) ? 'sign-in-required' : 'unreachable';
    }
  },
});

const createHost = async (): Promise<UsageHost> => {
  const folder = await prepare();
  const { readStoredCredential } = await import('@earendil-works/pi-coding-agent');
  const { events, context, close } = await startSession(folder);

  process.once('exit', close);

  const { sessionManager, modelRegistry } = context;
  const signIns = createSignIns(modelRegistry, readStoredCredential);

  const ask = (providerId: string, signal: AbortSignal) =>
    reading.run(true, () =>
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
      ),
    );

  return {
    query: async (family, signal) => {
      const answer = await ask(family, signal);
      const signIn = signInOf(context, family, readStoredCredential);

      // pi-usage says only that the sign-in couldn't be used; Pi says whether it has to be renewed.
      const problem =
        signIn === 'oauth' && isRecord(answer) && answer.reason === 'auth-unavailable'
          ? await signIns.problem(family)
          : undefined;

      return toProviderResult(family, answer, signIn, problem);
    },
    run: (read) => reading.run(true, read),
    extraUsage: async (signal) => toExtraUsage(await ask('anthropic', signal)),
    signedIn: () =>
      PI_USAGE_FAMILIES.filter((family) => signInOf(context, family, readStoredCredential)),
    anthropicToken: signIns.anthropicToken,
    close: async () => {
      process.removeListener('exit', close);
      close();
    },
  };
};

let host: Promise<UsageHost> | undefined;

/** Ends the usage session, if one started. */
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
