import type { AuthEvent, AuthInteraction, AuthPrompt } from '@earendil-works/pi-ai';
import { getAgentDir, ModelRuntime, SettingsManager } from '@earendil-works/pi-coding-agent';
import { PROVIDER_USAGE_FAMILIES, usageAccountLabel } from '@visor/shared/models/provider-usage';
import {
  IMAGE_LOGIN,
  type LoginMethod,
  type ModelLogin,
  type ModelLoginProvider,
  type ModelLoginState,
  type ModelLoginStatus,
  type ModelProvider,
  ProviderIdSchema,
} from '@visor/shared/setup';
import { ThinkingLevelSchema } from '@visor/shared/types';
import * as z from 'zod';

import { imageProvider } from '@/server/images/auth';
import { modelOption } from '@/server/models/agent';
import { readGlobalSettings } from '@/server/models/model-runtime';
import { PROVIDER_SIGN_OUTS } from '@/server/models/provider-traits';
import { BUNDLED_PROVIDERS } from '@/server/models/settings/package-providers';
import { homeDirectory } from '@/server/runtime/home';

/** The parts of Pi's model runtime that sign in and report who is signed in. */
export type LoginRuntime = Pick<
  ModelRuntime,
  'login' | 'logout' | 'getProviderAuthStatus' | 'checkAuth' | 'listCredentials' | 'getProviders'
>;

type PiProvider = ReturnType<LoginRuntime['getProviders']>[number];

// The model new tasks start on, for providers whose first listed model isn't the one to use.
const DEFAULT_MODELS: Record<string, string> = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-6.1-sol',
  'openai-codex': 'gpt-6.1-sol',
  'github-copilot': 'gpt-6.1-sol',
};

// Pi calls a provider whose key or sign-in lives elsewhere ambient-only, and gives it no login. Visor
// can't sign in or out of it, and once its models run, it's signed in. Claude Code is one.
const signsInElsewhere = (provider: PiProvider) =>
  Boolean(provider.auth.apiKey && !provider.auth.apiKey.login);

const methods = (provider: PiProvider) => ({
  oauth: Boolean(provider.auth.oauth),
  apiKey: Boolean(provider.auth.apiKey?.login),
});

const defaultModel = (provider: PiProvider) => {
  const ids = provider.getModels().map((model) => model.id);
  const preferred = DEFAULT_MODELS[provider.id];

  return preferred && ids.includes(preferred) ? preferred : ids[0];
};

const promptOf = (prompt: AuthPrompt): ModelLoginState['prompt'] =>
  prompt.type === 'select'
    ? { type: 'select', message: prompt.message, options: [...prompt.options] }
    : { type: prompt.type, message: prompt.message, placeholder: prompt.placeholder };

type Notes = Readonly<Record<string, () => Promise<string | undefined>>>;

type Session = {
  state?: ModelLoginState;
  controller?: AbortController;
  answer?: (value: string) => void;
};

const update = (session: Session, next: Partial<ModelLoginState>) => {
  if (session.state) session.state = { ...session.state, ...next };
};

// A flow a newer sign-in replaced keeps quiet, so nothing it says reaches the owner's panel.
const interaction = (session: Session, signal: AbortSignal): AuthInteraction => ({
  signal,
  notify: (event: AuthEvent) => {
    if (signal.aborted) return;

    if (event.type === 'auth_url') update(session, { url: event.url });

    if (event.type === 'device_code')
      update(session, {
        code: { userCode: event.userCode, verificationUri: event.verificationUri },
      });

    if (event.type === 'progress' || event.type === 'info')
      update(session, { message: event.message });

    // The page a provider's notice links to, like Google's for Antigravity, is the one to open.
    if (event.type === 'info' && event.links?.[0]) update(session, { url: event.links[0].url });
  },
  prompt: (prompt) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Sign-in cancelled.'));

        return;
      }

      const cancelled = AbortSignal.any(prompt.signal ? [signal, prompt.signal] : [signal]);
      let asking = true;

      update(session, { prompt: promptOf(prompt) });
      session.answer = (value) => {
        asking = false;
        update(session, { prompt: undefined });
        resolve(value);
      };
      // A flow that no longer needs the answer, like a sign-in the browser finished by itself,
      // takes the question back, unless it was answered, and the panel shows another by now.
      cancelled.addEventListener(
        'abort',
        () => {
          if (!asking) return;

          asking = false;
          update(session, { prompt: undefined });
          session.answer = undefined;
          reject(new Error('Sign-in cancelled.'));
        },
        { once: true },
      );
    }),
});

const stop = (session: Session) => {
  session.controller?.abort();
  session.controller = undefined;
  session.answer = undefined;
};

type PiDefaults = Pick<
  ReturnType<typeof readGlobalSettings>,
  'defaultProvider' | 'defaultModel' | 'defaultThinkingLevel'
>;

// Pi's own default, kept only while setup could start on it: its provider signed in here and the
// model still listed.
const piDefault = (
  { defaultProvider, defaultModel, defaultThinkingLevel }: PiDefaults,
  signedIn: PiProvider[],
): ModelLoginStatus['piDefault'] => {
  const provider = signedIn.find((item) => item.id === defaultProvider);

  if (!provider || !defaultModel || !provider.getModels().some(({ id }) => id === defaultModel))
    return;

  return {
    provider: provider.id,
    model: defaultModel,
    ...(z.validate(ThinkingLevelSchema, defaultThinkingLevel)
      ? { thinkingLevel: defaultThinkingLevel }
      : {}),
  };
};

// Unreadable Pi settings only mean setup has no default of Pi's to start from.
const readPiDefaults = (): PiDefaults => {
  try {
    return readGlobalSettings();
  } catch {
    return {};
  }
};

const SUPPORTED: ReadonlySet<string> = new Set([...PROVIDER_USAGE_FAMILIES, IMAGE_LOGIN]);

// Pi calls its older ChatGPT sign-in "OpenAI Codex"; here it's Codex, as the owner knows it. Its
// Google Antigravity provider is Antigravity.
const NAMES: Record<string, string> = {
  'openai-codex': usageAccountLabel('openai-codex'),
  antigravity: usageAccountLabel('antigravity'),
};

const describe = (
  provider: PiProvider,
  configured: boolean,
  usable: boolean,
  stored: boolean,
  note?: string,
): ModelProvider => {
  const account = provider.auth.oauth;

  return {
    id: provider.id,
    name: NAMES[provider.id] ?? provider.name,
    // Claude Code keeps its own sign-in, which only Claude Code signs out of.
    ...(stored && !signsInElsewhere(provider) ? { signOut: true } : {}),
    ...(account ? { signIn: account.loginLabel ?? account.name } : {}),
    apiKey: methods(provider).apiKey,
    configured,
    ...(usable ? { defaultModel: defaultModel(provider) } : {}),
    ...(note ? { note } : {}),
  };
};

// Pi saves settings in the background, so the id is on disk before a sign-in sends it.
const readDeviceId = async () => {
  const settings = SettingsManager.create(homeDirectory(), getAgentDir());
  const id = settings.getOrCreateDeviceId();

  await settings.flush();

  return id;
};

// Runs the provider's own flow in the background; the owner follows it through status().
const start = async (
  session: Session,
  models: LoginRuntime,
  provider: ModelLoginProvider,
  method: LoginMethod,
  deviceId: () => Promise<string>,
  controller: AbortController,
  signedIn: (provider: ModelLoginProvider) => void,
) => {
  const device = await deviceId();
  const { signal } = controller;

  if (signal.aborted) throw new Error('Sign-in cancelled.');

  session.state = { provider, method, status: 'waiting' };

  models.login(provider, method, interaction(session, signal), { getDeviceId: () => device }).then(
    () => {
      if (signal.aborted) return;

      update(session, { status: 'done', prompt: undefined });
      signedIn(provider);
    },
    (error: unknown) => {
      if (!signal.aborted)
        update(session, {
          status: 'failed',
          prompt: undefined,
          error: error instanceof Error ? error.message : 'Sign-in failed.',
        });
    },
  );

  return session.state;
};

const loginStatus = async (
  models: LoginRuntime,
  offered: (stored: Set<string>) => PiProvider[],
  defaults: () => PiDefaults,
  session: Session,
  notes: Notes,
) => {
  // Stored sign-ins come from Pi's credentials and the auth status adds runtime keys. Without a
  // refresh that status misses keys from the environment, which Pi's own check reads.
  const stored = new Set((await models.listCredentials()).map((item) => item.providerId));
  const listed = offered(stored);

  const signedIn = (provider: PiProvider) =>
    stored.has(provider.id) || models.getProviderAuthStatus(provider.id).configured;

  // A key in the environment runs the models, but a card says signed in only for a sign-in the
  // owner made, so an ANTHROPIC_API_KEY never passes for a Claude subscription.
  const usable = async (provider: PiProvider) =>
    signedIn(provider) ||
    Boolean(
      await models
        .checkAuth(provider.id)
        .catch(
          () =>
            /* An unreadable credential store cannot mark a provider usable during setup. */ undefined,
        ),
    );

  const ready = (
    await Promise.all(listed.map(async (provider) => ((await usable(provider)) ? [provider] : [])))
  ).flat();

  const readyIds = new Set(ready.map((provider) => provider.id));
  const preferred = piDefault(defaults(), ready);

  const noted = new Map(
    await Promise.all(
      listed.map(
        async (provider) =>
          [provider.id, signedIn(provider) ? await notes[provider.id]?.() : undefined] as const,
      ),
    ),
  );

  return {
    providers: listed.map((provider) => {
      const ready = readyIds.has(provider.id);

      // Claude Code keeps its own sign-in, so once its models run, it's signed in.
      return describe(
        provider,
        signedIn(provider) || (signsInElsewhere(provider) && ready),
        ready,
        stored.has(provider.id),
        noted.get(provider.id),
      );
    }),
    models: ready.flatMap((provider) => provider.getModels().map(modelOption)),
    ...(preferred ? { piDefault: preferred } : {}),
    login: session.state,
  };
};

const freshRuntime = async () => {
  const models = await ModelRuntime.create({ refreshOnCreate: false });

  models.registerNativeProvider(imageProvider);

  for (const provider of BUNDLED_PROVIDERS) models.registerNativeProvider(provider);

  return models;
};

/**
 * One sign-in at a time, through Pi's own flows: an account sign-in opens a page or shows a code,
 * and an API key, or a provider's other credentials, is asked for step by step.
 */
type ModelLoginOptions = {
  /** A fresh runtime each time reads Pi's credentials as they are now, without a catalog refresh. */
  runtime?: () => Promise<LoginRuntime>;
  /** The build's providers; unset offers every one Pi can sign in to. */
  allowed?: readonly ModelLoginProvider[];
  /** The default model in Pi's settings, as the Pi terminal app leaves it. */
  defaults?: () => PiDefaults;
  /**
   * The installation's id, which Sign in with ChatGPT sends: the one the Pi terminal app keeps, or
   * a new one saved where it would.
   */
  deviceId?: () => Promise<string>;
  /** Told once a sign-in finishes, so models its provider refused can be tried again. */
  signedIn?: (provider: ModelLoginProvider) => void;
  /** What signing out of a provider takes beyond the login Pi saved, by provider id. */
  signOuts?: Readonly<Record<string, () => Promise<void>>>;
  /** A line a signed-in provider's card shows, by provider id. */
  notes?: Notes;
};

// Providers Visor can read usage for, and the image sign-in, of those this build allows. Another one
// shows only while the owner is signed in to it, so they can sign out.
const offeredProviders = (
  models: LoginRuntime,
  allowed: ReadonlySet<string> | undefined,
  stored: ReadonlySet<string> = new Set(),
) =>
  models
    .getProviders()
    // A custom provider from the owner's models.json can have any id; setup offers the ones its
    // routes accept, and the rest stay in Settings, Models.
    .filter((provider) => z.validate(ProviderIdSchema, provider.id))
    .filter((provider) => !allowed || allowed.has(provider.id))
    .filter((provider) => methods(provider).oauth || methods(provider).apiKey)
    .filter((provider) => SUPPORTED.has(provider.id) || stored.has(provider.id));

export const createModelLogin = ({
  runtime = freshRuntime,
  allowed,
  defaults = readPiDefaults,
  deviceId = readDeviceId,
  signedIn = () => undefined,
  signOuts = PROVIDER_SIGN_OUTS,
  notes = {},
}: ModelLoginOptions = {}): ModelLogin => {
  const session: Session = {};
  const offeredIds = allowed && new Set(allowed);

  return {
    status: async () => {
      const models = await runtime();

      return loginStatus(
        models,
        (stored) => offeredProviders(models, offeredIds, stored),
        defaults,
        session,
        notes,
      );
    },
    start: async (provider, method) => {
      // The last sign-in stops before anything waits, so two quick starts never share the panel.
      stop(session);

      const controller = new AbortController();

      session.controller = controller;

      const models = await runtime();
      const found = offeredProviders(models, offeredIds).find((item) => item.id === provider);

      if (!found) throw new Error('This build of Visor signs in elsewhere.');

      if (!methods(found)[method === 'oauth' ? 'oauth' : 'apiKey'])
        throw new Error(`${found.name} doesn't sign in that way.`);

      return start(session, models, provider, method, deviceId, controller, signedIn);
    },
    answer: (value) => {
      if (!session.answer) throw new Error('Nothing is waiting for an answer.');

      session.answer(value);
    },
    cancel: () => {
      stop(session);
      session.state = undefined;
    },
    signOut: async (provider) => {
      const models = await runtime();
      const stored = (await models.listCredentials()).some((item) => item.providerId === provider);
      const found = models.getProviders().find((item) => item.id === provider);

      if (!stored || !found || signsInElsewhere(found))
        throw new Error("Visor isn't signed in to that provider.");

      await models.logout(provider);
      // What Pi doesn't hold: a provider's own login, which would otherwise outlive this sign-out.
      await signOuts[provider]?.();
    },
  };
};
