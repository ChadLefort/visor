import { afterAll, expect, mock, test } from 'bun:test';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AuthInteraction } from '@earendil-works/pi-ai';
import { SettingsManager } from '@earendil-works/pi-coding-agent';
import type { ModelLogin, ModelLoginState } from '@visor/shared/setup/setup';
import { eventually } from '@visor/testing/eventually.fixture';

import { ownPiDirectory } from './pi-directory.fixture';

const piDirectory = ownPiDirectory();

// oxlint-disable-next-line visor/comments -- the real sign-out touches the owner's Keychain
// The real sign-out also deletes Antigravity's entry from the owner's Keychain.
const antigravity = await import('@visor/antigravity/provider');
const antigravitySignOuts: string[] = [];

await mock.module('@visor/antigravity/provider', () => ({
  ...antigravity,
  signOutAntigravity: async () => {
    antigravitySignOuts.push('antigravity');
  },
}));

afterAll(async () => {
  await mock.module('@visor/antigravity/provider', () => antigravity);
});

const { createModelLogin } = await import('./model-login');

type LoginRuntime = Awaited<
  ReturnType<NonNullable<NonNullable<Parameters<typeof createModelLogin>[0]>['runtime']>>
>;

type FakeProvider = ReturnType<LoginRuntime['getProviders']>[number];

const provider = (
  id: string,
  name: string,
  {
    oauth,
    apiKey,
    ambient,
    models,
  }: { oauth?: string; apiKey?: boolean; ambient?: boolean; models: string[] },
) =>
  ({
    id,
    name,
    auth: {
      ...(oauth ? { oauth: { name, loginLabel: oauth } } : {}),
      ...(apiKey ? { apiKey: { name: `${name} API key`, login: () => {} } } : {}),
      // Like Claude Code's: found where its own tool keeps it, so Pi has no login to run.
      ...(ambient ? { apiKey: { name: `${name} login` } } : {}),
    },
    getModels: () =>
      models.map((model) => ({ id: model, provider: id, name: model, contextWindow: 200_000 })),
  }) as unknown as FakeProvider;

const PROVIDERS = [
  provider('anthropic', 'Anthropic', {
    oauth: 'Anthropic (Claude Pro/Max)',
    apiKey: true,
    models: ['claude-sonnet-5-5', 'claude-opus-5-5'],
  }),
  provider('openai', 'OpenAI', {
    oauth: 'Sign in with ChatGPT',
    apiKey: true,
    models: ['gpt-6.1-sol'],
  }),
  provider('openai-codex', 'OpenAI Codex (legacy)', {
    oauth: 'ChatGPT',
    models: ['gpt-6.1-sol'],
  }),
  provider('github-copilot', 'GitHub Copilot', {
    oauth: 'GitHub Copilot',
    apiKey: true,
    models: [],
  }),
  provider('fireworks', 'Fireworks', { apiKey: true, models: ['fireworks-model'] }),
  // A provider Visor can't read usage for, offered only while it's signed in.
  provider('groq', 'Groq', { apiKey: true, models: ['openai/gpt-oss-120b'] }),
  // A custom provider from models.json, with an id setup's routes don't take.
  provider('LM_Studio', 'LM Studio', { apiKey: true, models: ['local'] }),
];

const fakeRuntime = () => {
  const configured = new Set<string>();
  const keys: string[] = [];
  const devices: (string | undefined)[] = [];

  const runtime: LoginRuntime = {
    getProviders: () => PROVIDERS,
    // Like Pi's runtime before a refresh, the auth status doesn't know stored sign-ins.
    getProviderAuthStatus: () => ({ configured: false }),
    checkAuth: async () => undefined,
    listCredentials: async () =>
      [...configured].map((providerId) => ({ providerId, type: 'oauth' as const })),
    login: async (id, type, interaction: AuthInteraction, options) => {
      devices.push(options?.getDeviceId?.());

      if (type === 'api_key') {
        keys.push(await interaction.prompt({ type: 'secret', message: 'API key' }));
      } else {
        interaction.notify({ type: 'auth_url', url: 'https://example.invalid/sign-in' });

        const code = await interaction.prompt({ type: 'manual_code', message: 'Paste the code' });

        if (code !== 'right') {
          throw new Error('Wrong code.');
        }
      }

      configured.add(id);

      return { type: 'api_key', key: 'unused' };
    },
    logout: async (id) => {
      configured.delete(id);
    },
  };

  return { runtime, keys, devices };
};

// oxlint-disable-next-line visor/comments -- sign-in continues asynchronously after the call returns
// A sign-in runs on in the background after start or answer returns, so tests wait for its state.
const loginWhen = (login: ModelLogin, ready: (state: ModelLoginState) => boolean) =>
  eventually(async () => {
    const { login: state } = await login.status();

    return state && ready(state) ? state : undefined;
  });

const asked = (login: ModelLogin) => loginWhen(login, (state) => state.prompt !== undefined);

const ended = (login: ModelLogin) => loginWhen(login, (state) => state.status !== 'waiting');

test('providers come from Pi with their own names and sign-ins', async () => {
  const { runtime } = fakeRuntime();
  const { providers } = await createModelLogin({ runtime: async () => runtime }).status();

  expect(providers.map((item) => item.id)).toEqual([
    'anthropic',
    'openai',
    'openai-codex',
    'github-copilot',
    'fireworks',
  ]);
  expect(providers[0]).toEqual({
    id: 'anthropic',
    name: 'Anthropic',
    signIn: 'Anthropic (Claude Pro/Max)',
    apiKey: true,
    configured: false,
  });
  expect(providers.find((item) => item.id === 'fireworks')?.signIn).toBeUndefined();
  expect(providers.find((item) => item.id === 'openai-codex')?.name).toBe('Codex');
});

test('a key from the environment runs the models without counting as signed in', async () => {
  const { runtime } = fakeRuntime();

  runtime.checkAuth = async (id) =>
    id === 'openai' ? { type: 'api_key', source: 'OPENAI_API_KEY' } : undefined;

  const status = await createModelLogin({ runtime: async () => runtime }).status();

  expect(status.providers.find((item) => item.id === 'openai')).toMatchObject({
    configured: false,
    defaultModel: 'gpt-6.1-sol',
  });
  expect(status.providers.find((item) => item.id === 'anthropic')?.configured).toBe(false);
  expect(status.models.map((model) => model.id)).toEqual(['gpt-6.1-sol']);
});

test('Claude Code counts as signed in once its own sign-in runs its models', async () => {
  const { runtime } = fakeRuntime();
  const providers = runtime.getProviders();

  runtime.getProviders = () => [
    ...providers,
    provider('claude-code', 'Claude Code', {
      oauth: 'Claude Code',
      ambient: true,
      models: ['default'],
    }),
  ];
  runtime.checkAuth = async (id) =>
    id === 'claude-code' ? { type: 'api_key', source: 'Claude Code CLI' } : undefined;

  const status = await createModelLogin({ runtime: async () => runtime }).status();

  expect(status.providers.find((item) => item.id === 'claude-code')).toMatchObject({
    configured: true,
    defaultModel: 'default',
  });
  expect(status.providers.find((item) => item.id === 'claude-code')?.signOut).toBeUndefined();
});

test('a sign-in shows its page, waits for the pasted code, then picks the default model', async () => {
  const { runtime } = fakeRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('anthropic', 'oauth');

  expect(await asked(login)).toMatchObject({
    provider: 'anthropic',
    method: 'oauth',
    status: 'waiting',
    url: 'https://example.invalid/sign-in',
    prompt: { type: 'manual_code', message: 'Paste the code' },
  });

  login.answer('right');
  await ended(login);

  const done = await login.status();

  expect(done.login?.status).toBe('done');
  expect(done.providers.find((item) => item.id === 'anthropic')).toMatchObject({
    configured: true,
    defaultModel: 'claude-opus-5-5',
  });
  expect(done.models.map((model) => `${model.provider}/${model.id}`)).toEqual([
    'anthropic/claude-sonnet-5-5',
    'anthropic/claude-opus-5-5',
  ]);
});

test('a second start while the first is still loading replaces it, and the answer goes to it', async () => {
  const { runtime, keys } = fakeRuntime();
  const second = Promise.withResolvers<void>();
  let calls = 0;

  // The first start's runtime comes only once the second has asked for one, so the second begins
  // before the first has a flow.
  const login = createModelLogin({
    runtime: async () => {
      calls += 1;

      if (calls === 1) {
        await second.promise;
      } else {
        second.resolve();
      }

      return runtime;
    },
  });

  const first = login.start('anthropic', 'oauth').catch((error: unknown) => error);

  await login.start('fireworks', 'api_key');
  expect(await first).toBeInstanceOf(Error);

  expect(await asked(login)).toMatchObject({
    provider: 'fireworks',
    prompt: { type: 'secret', message: 'API key' },
  });

  login.answer('gsk-test');
  await ended(login);
  expect(keys).toEqual(['gsk-test']);
  expect((await login.status()).login?.status).toBe('done');
});

test('an API key is asked for step by step, like any other prompt', async () => {
  const { runtime, keys } = fakeRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('fireworks', 'api_key');

  expect((await asked(login)).prompt).toEqual({ type: 'secret', message: 'API key' });

  login.answer('gsk-fixture');
  await ended(login);

  expect(keys).toEqual(['gsk-fixture']);
  expect((await login.status()).providers.find((item) => item.id === 'fireworks')).toMatchObject({
    configured: true,
    defaultModel: 'fireworks-model',
  });
});

test('a failed sign-in says why, and a cancelled one is forgotten', async () => {
  const { runtime } = fakeRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('openai', 'oauth');
  await asked(login);
  login.answer('wrong');

  expect(await ended(login)).toMatchObject({ status: 'failed', error: 'Wrong code.' });

  await login.start('openai', 'oauth');
  login.cancel();

  expect((await login.status()).login).toBeUndefined();
  expect(() => login.answer('late')).toThrow();
});

test('a release signs in only to its own providers, and only the ways they support', async () => {
  const { runtime } = fakeRuntime();

  const login = createModelLogin({
    runtime: async () => runtime,
    allowed: ['anthropic', 'github-copilot'],
  });

  expect((await login.status()).providers.map((item) => item.id)).toEqual([
    'anthropic',
    'github-copilot',
  ]);
  await expect(login.start('openai', 'oauth')).rejects.toThrow();
  await expect(login.start('fireworks', 'api_key')).rejects.toThrow();

  const every = createModelLogin({ runtime: async () => runtime });

  await expect(every.start('fireworks', 'oauth')).rejects.toThrow("doesn't sign in that way");
  await expect(every.start('groq', 'api_key')).rejects.toThrow('signs in elsewhere');
  await expect(every.start('openai-codex', 'oauth')).resolves.toMatchObject({ status: 'waiting' });
  every.cancel();
});

test("Pi's own default model is offered only while its provider is signed in and still has it", async () => {
  const { runtime } = fakeRuntime();
  const login = createModelLogin({ runtime: async () => runtime });
  const settings = join(piDirectory, 'settings.json');

  const piDefault = async (defaultModel: string) => {
    await writeFile(
      settings,
      JSON.stringify({ defaultProvider: 'openai', defaultModel, defaultThinkingLevel: 'low' }),
    );

    return (await login.status()).piDefault;
  };

  expect(await piDefault('gpt-6.1-sol')).toBeUndefined();

  await runtime.login('openai', 'api_key', {
    notify: () => {},
    prompt: async () => 'key',
  });

  expect(await piDefault('gpt-6.1-sol')).toEqual({
    provider: 'openai',
    model: 'gpt-6.1-sol',
    thinkingLevel: 'low',
  });
  expect(await piDefault('gpt-5')).toBeUndefined();

  await rm(settings);
});

test('a sign-in carries the installation’s device id, which Sign in with ChatGPT needs', async () => {
  const { runtime, devices } = fakeRuntime();

  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('openai', 'api_key');
  await asked(login);

  // oxlint-disable-next-line visor/comments -- Pi persists the device id in its directory
  // The id Pi saved in its own directory, so every later sign-in sends the same one.
  const saved = SettingsManager.create(tmpdir(), piDirectory).getOrCreateDeviceId();

  expect(devices).toEqual([saved]);
});

test("a provider Visor can't read usage for shows only while signed in, so it can be signed out", async () => {
  const { runtime } = fakeRuntime();
  const login = createModelLogin({ runtime: async () => runtime });
  const ids = async () => (await login.status()).providers.map((item) => item.id);

  expect(await ids()).not.toContain('groq');

  await runtime.login('groq', 'api_key', { notify: () => {}, prompt: async () => 'key' });

  expect((await login.status()).providers.find((item) => item.id === 'groq')).toMatchObject({
    configured: true,
    signOut: true,
  });

  await login.signOut('groq');

  expect(await ids()).not.toContain('groq');
  await expect(login.signOut('groq')).rejects.toThrow("isn't signed in");
});

const antigravityRuntime = () => {
  const { runtime } = fakeRuntime();
  const stored = new Set<string>();
  const aborted = new AbortController();

  const google = provider('antigravity', 'Google Antigravity (ACP)', {
    oauth: 'Sign in with Google',
    apiKey: true,
    models: ['gemini-3.8-flash'],
  });

  runtime.getProviders = () => [...PROVIDERS, google];
  runtime.listCredentials = async () =>
    [...stored].map((providerId) => ({ providerId, type: 'oauth' as const }));
  runtime.login = async (id, _type, interaction: AuthInteraction) => {
    interaction.notify({
      type: 'info',
      message: 'Open this URL in a browser.',
      links: [{ url: 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture' }],
    });
    await interaction.prompt({
      type: 'manual_code',
      message: 'Paste the final localhost callback URL',
      signal: aborted.signal,
    });
    stored.add(id);

    return { type: 'oauth', access: 'marker', refresh: 'marker', expires: Number.MAX_SAFE_INTEGER };
  };
  runtime.logout = async (id) => {
    stored.delete(id);
  };

  return { runtime, aborted };
};

test("a provider's notice that links to its sign-in page shows that page", async () => {
  const { runtime } = antigravityRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('antigravity', 'oauth');

  expect(await asked(login)).toMatchObject({
    provider: 'antigravity',
    status: 'waiting',
    url: 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture',
    message: 'Open this URL in a browser.',
    prompt: { type: 'manual_code' },
  });
});

test('a pasted-address question goes away when the sign-in finishes without it', async () => {
  const { runtime, aborted } = antigravityRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('antigravity', 'oauth');
  await asked(login);
  aborted.abort();

  expect((await ended(login)).prompt).toBeUndefined();
  expect(() => login.answer('late')).toThrow();
});

test("Antigravity signs out of Pi's saved login and its own", async () => {
  const { runtime } = antigravityRuntime();
  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('antigravity', 'oauth');
  await asked(login);
  login.answer('http://127.0.0.1:1/?code=fixture');
  await ended(login);

  expect((await login.status()).providers.find((item) => item.id === 'antigravity')).toMatchObject({
    name: 'Antigravity',
    configured: true,
    signOut: true,
  });

  await login.signOut('antigravity');

  expect(antigravitySignOuts).toEqual(['antigravity']);
  expect(
    (await login.status()).providers.find((item) => item.id === 'antigravity')?.configured,
  ).toBe(false);
});

test("a sign-in's earlier question being taken back leaves the question that follows it", async () => {
  const { runtime } = fakeRuntime();
  const first = new AbortController();
  const answers: string[] = [];

  runtime.login = async (_id, _type, interaction: AuthInteraction) => {
    answers.push(
      await interaction.prompt({ type: 'text', message: 'First', signal: first.signal }),
      await interaction.prompt({ type: 'text', message: 'Second' }),
    );

    return { type: 'api_key', key: 'unused' };
  };

  const login = createModelLogin({ runtime: async () => runtime });

  await login.start('fireworks', 'api_key');
  await asked(login);
  login.answer('one');
  await loginWhen(login, (state) => state.prompt?.message === 'Second');
  first.abort();

  expect((await login.status()).login?.prompt).toMatchObject({ message: 'Second' });
  login.answer('two');
  await ended(login);
  expect(answers).toEqual(['one', 'two']);
});
