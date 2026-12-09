import { afterEach, expect, spyOn, test, vi } from 'bun:test';
import { createHash } from 'node:crypto';

import type { ProviderAuthInteraction } from '@earendil-works/pi-ai';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import { eventually } from '@visor/testing/eventually.fixture';

import { createModelLogin } from '~/server/setup/model-login';
import { ownPiDirectory } from '~/server/setup/pi-directory.fixture';

import { imageLogin } from './login';

ownPiDirectory();

const token = `a.${Buffer.from(
  JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct-1' } }),
).toString('base64url')}.c`;

const tokens = () =>
  Promise.resolve(
    new Response(
      JSON.stringify({ access_token: token, refresh_token: 'refresh', expires_in: 3600 }),
    ),
  );

const realFetch = globalThis.fetch;

afterEach(() => {
  vi.restoreAllMocks();
});

const exchangeTokens = (bodies: URLSearchParams[]) =>
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (input: RequestInfo | URL, init?: RequestInit) => {
        if (input !== 'https://auth.openai.com/oauth/token') return realFetch(input, init);

        bodies.push(init?.body as URLSearchParams);

        return tokens();
      },
      { preconnect: realFetch.preconnect },
    ),
  );

type Run = {
  answer: (url: URL) => Promise<string>;
  controller?: AbortController;
  port?: number;
};

// Runs a sign-in against a stand-in for OpenAI, so nothing here leaves the machine.
const run = async ({ answer, controller = new AbortController(), port = 0 }: Run) => {
  let page: URL | undefined;
  const bodies: URLSearchParams[] = [];

  const interaction: ProviderAuthInteraction = {
    signal: controller.signal,
    notify: (event) => {
      if (event.type === 'auth_url') page = new URL(event.url);
    },
    prompt: () => {
      if (!page) throw new Error('Asked before showing the sign-in page.');

      return answer(page);
    },
  };

  exchangeTokens(bodies);

  const credential = await imageLogin(interaction, { port });

  return { credential, page, body: bodies[0] };
};

const redirect = (state: string | null, extra = 'code=the-code') =>
  `http://localhost:1455/auth/callback?state=${state}&${extra}`;

test('a pasted address finishes the sign-in, proving it came from this attempt', async () => {
  const { credential, page, body } = await run({
    answer: (url) => Promise.resolve(redirect(url.searchParams.get('state'))),
  });

  expect(credential).toMatchObject({
    type: 'oauth',
    access: token,
    refresh: 'refresh',
    accountId: 'acct-1',
  });
  expect(page?.host).toBe('auth.openai.com');
  expect(body?.get('code')).toBe('the-code');
  expect(page?.searchParams.get('code_challenge')).toBe(
    createHash('sha256')
      .update(body?.get('code_verifier') ?? '')
      .digest('base64url'),
  );
});

test('the browser coming back finishes it without anything being pasted', async () => {
  const port = 20_000 + Math.floor(Math.random() * 20_000);

  const { body } = await run({
    port,
    answer: async (url) => {
      await fetch(
        `http://127.0.0.1:${port}/auth/callback?state=${url.searchParams.get('state')}&code=back`,
      );

      return new Promise(() => {});
    },
  });

  expect(body?.get('code')).toBe('back');
});

test.each([
  ['an address from another attempt', () => redirect('other'), "isn't the right address"],
  ['something that is no address', () => 'not a url', "isn't the right address"],
  [
    'an address on another site',
    (state: string | null) => `http://evil.test/auth/callback?state=${state}&code=x`,
    "isn't the right address",
  ],
  [
    'a declined sign-in',
    (state: string | null) => redirect(state, 'error=access_denied'),
    'declined',
  ],
])('%s never gets a token', async (_, pasted, error) => {
  await expect(
    run({ answer: (url) => Promise.resolve(pasted(url.searchParams.get('state'))) }),
  ).rejects.toThrow(error);
});

test('a pasted address with spaces around it still finishes the sign-in', async () => {
  const { body } = await run({
    answer: (url) => Promise.resolve(`  ${redirect(url.searchParams.get('state'))} `),
  });

  expect(body?.get('code')).toBe('the-code');
});

test('cancelling stops the sign-in and lets go of the callback port', async () => {
  const controller = new AbortController();
  const port = 20_000 + Math.floor(Math.random() * 20_000);

  const asked = Promise.withResolvers<void>();

  const pending = run({
    port,
    controller,
    answer: () => {
      asked.resolve();

      return new Promise(() => {});
    },
  });

  await asked.promise;
  controller.abort();
  await expect(pending).rejects.toThrow('cancelled');

  const again = Bun.serve({ port, fetch: () => new Response('') });

  await again.stop(true);
});

test('Settings can sign in for images: the app offers it and starts the real flow', async () => {
  const login = createModelLogin();
  const { providers } = await login.status();

  expect(providers.find(({ id }) => id === IMAGE_LOGIN)).toMatchObject({
    name: 'ChatGPT images',
    signIn: 'Image generation',
    apiKey: false,
    configured: false,
  });
  expect(providers.find(({ id }) => id === IMAGE_LOGIN)?.defaultModel).toBeUndefined();

  await login.start(IMAGE_LOGIN, 'oauth');

  const state = await eventually(async () => {
    const { login: started } = await login.status();

    return started?.url ? started : undefined;
  });

  expect(new URL(state?.url ?? '').host).toBe('auth.openai.com');
  expect(state?.prompt).toMatchObject({
    type: 'manual_code',
    placeholder: expect.stringContaining('localhost:1455'),
  });

  login.cancel();
});
