import type { Page } from '@playwright/test';
import type { SettingsSnapshot } from '@visor/shared/settings';
import type { ModelLoginStatus } from '@visor/shared/setup';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from '@/web/settings/fixtures.test-utils';

const snapshot: SettingsSnapshot = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, setupRerun: true },
  restartRequired: false,
};

const provider = (id: string, name: string, configured = false) => ({
  id,
  name,
  signIn: name,
  apiKey: false,
  configured,
});

// Every provider Visor reads usage for, and DeepSeek already signed in through Pi.
const models: ModelLoginStatus = {
  providers: [
    provider('anthropic', 'Anthropic'),
    provider('openai', 'OpenAI'),
    provider('openai-codex', 'ChatGPT (Codex sign-in)'),
    provider('github-copilot', 'GitHub Copilot'),
    provider('claude-code', 'Claude Code'),
    { ...provider('deepseek', 'DeepSeek', true), signIn: undefined, apiKey: true, signOut: true },
    provider('xai', 'xAI'),
  ],
  models: [],
};

const openModels = async (page: Page, openFixture: (url: URL) => Promise<void>) => {
  await fakeBackend(page, (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname === '/api/setup/models') return Response.json(models);

    return undefined;
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(new URL('./SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: 'Models' }).click();
};

const cards = (page: Page) => page.locator('.setup-providers > .setup-provider strong');

test('setup offers Claude Code, Codex and Copilot first, with a signed-in provider beside them and the rest under More', async ({
  page,
  openFixture,
}) => {
  await openModels(page, openFixture);

  await expect(cards(page)).toHaveText([
    'Claude Code',
    'ChatGPT (Codex sign-in)',
    'GitHub Copilot',
    'DeepSeek',
  ]);
  await expect(page.getByRole('button', { name: 'Sign out of DeepSeek' })).toBeVisible();

  const more = page.getByRole('button', { name: 'More providers (3)' });

  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(cards(page)).toHaveText([
    'Claude Code',
    'ChatGPT (Codex sign-in)',
    'GitHub Copilot',
    'DeepSeek',
    'Anthropic',
    'OpenAI',
    'xAI',
  ]);
  await expect(page.getByRole('button', { name: 'Fewer providers' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  // Each provider wears its own mark.
  await expect(page.locator('.setup-provider-mark svg')).toHaveCount(7);
});
