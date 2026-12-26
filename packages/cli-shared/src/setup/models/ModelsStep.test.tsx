import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ModelLoginState, ModelLoginStatus } from '@visor/shared/setup/setup';

import { openSetup } from '../frame/setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const COPILOT = {
  id: 'github-copilot',
  name: 'GitHub Copilot',
  signIn: 'GitHub Copilot',
  apiKey: false,
  configured: false,
};

const CLAUDE_CODE = { ...COPILOT, id: 'claude-code', name: 'Claude Code' };

const OPENROUTER = { id: 'openrouter', name: 'OpenRouter', apiKey: true, configured: false };

const SOL = {
  provider: 'github-copilot',
  id: 'gpt-6.2-sol',
  name: 'GPT-6.2 Sol',
  contextWindow: 200_000,
  thinkingLevels: [],
};

const LUNA = { ...SOL, id: 'gpt-6-luna', name: 'GPT-6 Luna' };

const openModels = async (waiting: Partial<ModelLoginState>) => {
  let login: ModelLoginState | undefined;
  let configured = false;
  let environmentKey = false;
  let claudeCode = CLAUDE_CODE;
  let reads = 0;
  const waiters: { at: number; resolve: () => void }[] = [];

  const status = (): ModelLoginStatus => {
    reads += 1;

    for (const { at, resolve } of waiters) if (reads >= at) resolve();

    const usable = configured || environmentKey;
    const signedIn = usable ? { configured, defaultModel: SOL.id } : {};

    return {
      providers: [{ ...COPILOT, ...signedIn }, OPENROUTER, claudeCode],
      models: usable ? [SOL, LUNA] : [],
      login,
    };
  };

  const page = await openSetup({
    settings: { setupRerun: true },
    answers: {
      [API_PATHS.setupModels]: status,
      [`POST ${API_PATHS.startModelLogin}`]: () => {
        login = { provider: COPILOT.id, method: 'oauth', status: 'waiting', ...waiting };

        return login;
      },
      [`POST ${API_PATHS.cancelModelLogin}`]: () => {
        login = undefined;

        return { ok: true };
      },
    },
  });

  cleanups.push(page.leave);
  await page.sees('Step 1 of 8');
  await page.press('3');
  await page.sees('GitHub Copilot');

  return {
    ...page,
    nextRead: () =>
      new Promise<void>((resolve) => {
        waiters.push({ at: reads + 1, resolve });
      }),
    failed: (error: string) => {
      login = { provider: COPILOT.id, method: 'oauth', status: 'failed', error };
    },
    signedIn: () => {
      login = { provider: COPILOT.id, method: 'oauth', status: 'done' };
      configured = true;
    },
    keyInEnvironment: () => {
      environmentKey = true;
    },
    claudeSignedIn: () => {
      claudeCode = { ...CLAUDE_CODE, configured: true };
    },
  };
};

test('shows the address and code to type, and moves on by itself once the browser is done', async () => {
  const page = await openModels({
    code: { userCode: 'K7QF-2MZD', verificationUri: 'https://github.example/login/device' },
  });

  await page.click('GitHub Copilot');
  await page.sees('K7QF-2MZD');
  await page.sees('https://github.example/login/device');
  await page.press('o');
  await page.until(() => page.backend.opened.length > 0);
  page.signedIn();
  await page.nextRead();
  await page.sees('Signed in');
  await page.enter();
  await page.sees('Connected');
  await page.sees('GPT-6.2 Sol');
  await page.enter();
  await page.sees('Step 4 of 8');
  expect(page.settings()).toMatchObject({ provider: 'github-copilot', model: 'gpt-6.2-sol' });
});

test('new tasks start on the model picked from those signed in to', async () => {
  const page = await openModels({});

  page.signedIn();
  await page.press('r');
  await page.click('Default model');
  await page.sees('New tasks start on it');
  await page.click('GPT-6 Luna');
  await page.until(() => page.settings().model === LUNA.id);
  await page.gone('New tasks start on it');
  await page.sees('Default model  GPT-6 Luna');
});

test('a key in the environment is a model to continue with', async () => {
  const page = await openModels({});

  await page.sees('Continue without a model');
  page.keyInEnvironment();
  await page.press('r');
  await page.sees('Default model  GPT-6.2 Sol');
  await page.gone('Continue without a model');
});

test('tries a sign-in that failed again in the same place', async () => {
  const page = await openModels({ url: 'https://github.example/login' });

  await page.click('GitHub Copilot');
  await page.sees('https://github.example/login');
  page.failed('The code ran out.');
  await page.nextRead();
  await page.sees('The code ran out.');
  await page.click('Try again');
  await page.sees('https://github.example/login');
  expect(page.sentTo(API_PATHS.startModelLogin)).toHaveLength(2);
});

test("says how to sign in to Claude Code, which Visor can't do, instead of starting a sign-in", async () => {
  const page = await openModels({});

  await page.click('Claude Code');
  await page.sees('claude auth login');
  await page.press('r');
  await page.sees("Claude Code isn't signed in yet.");
  await page.sees('claude auth login');
  page.claudeSignedIn();
  await page.press('r');
  await page.gone('claude auth login');
  await page.sees('Connected');
  expect(page.sentTo(API_PATHS.startModelLogin)).toEqual([]);
});

const KEY = 'sk-fixture-companion-cube';

test('sends a pasted key and never draws it', async () => {
  const page = await openModels({
    provider: OPENROUTER.id,
    method: 'api_key',
    prompt: { type: 'secret', message: 'Enter the OpenRouter API key' },
  });

  await page.click('More providers');
  await page.click('OpenRouter');
  await page.sees('Enter the OpenRouter API key');
  await page.enter();
  await page.paste(KEY);
  await page.sees('•'.repeat(KEY.length));
  expect(await page.frame()).not.toContain('companion');
  await page.enter();
  await page.until(() => page.sentTo(API_PATHS.answerModelLogin).length > 0);
  expect(page.sentTo(API_PATHS.answerModelLogin)).toEqual([{ value: KEY }]);
});
