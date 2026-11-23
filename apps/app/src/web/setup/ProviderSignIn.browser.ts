import type { Page } from '@playwright/test';
import type { SettingsSnapshot } from '@visor/shared/settings';
import type { ModelLoginStatus } from '@visor/shared/setup';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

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

const key = (id: string, name: string) => ({
  ...provider(id, name),
  signIn: undefined,
  apiKey: true,
});

// Every provider Visor offers, and DeepSeek, which it doesn't, signed in through Pi already.
const status = (): ModelLoginStatus => ({
  providers: [
    provider('anthropic', 'Anthropic'),
    provider('openai', 'OpenAI'),
    provider('openai-codex', 'Codex'),
    provider('github-copilot', 'GitHub Copilot'),
    provider('claude-code', 'Claude Code'),
    provider('xai', 'xAI'),
    key('fireworks', 'Fireworks'),
    { ...key('deepseek', 'DeepSeek'), configured: true, signOut: true },
  ],
  models: [],
});

const openModels = async (page: Page, openFixture: OpenFixture) => {
  let login: ModelLoginStatus['login'];

  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings') return Response.json(snapshot);

    if (pathname === '/api/setup/models') return Response.json({ ...status(), login });

    if (pathname === '/api/setup/models/login') {
      const { provider: id, method } = (await request.json()) as {
        provider: string;
        method: 'oauth' | 'api_key';
      };

      login = {
        provider: id,
        method,
        status: 'waiting',
        prompt: { type: 'secret', message: 'API key' },
      };

      return Response.json(login);
    }

    return undefined;
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(new URL('./SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: 'Models' }).click();
};

const names = (page: Page, group: string) =>
  page.getByRole('region', { name: group }).locator('.provider-text strong');

test('setup offers Claude Code, Codex and Copilot first, shows a signed-in provider as connected, and the rest under More', async ({
  page,
  openFixture,
}) => {
  await openModels(page, openFixture);

  await expect(names(page, 'Connected')).toHaveText(['DeepSeek']);
  await expect(names(page, 'Add a provider')).toHaveText([
    'Claude Code',
    'Codex',
    'GitHub Copilot',
  ]);

  const more = page.getByRole('button', { name: 'More providers (4)' });

  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(names(page, 'Add a provider')).toHaveText([
    'Claude Code',
    'Codex',
    'GitHub Copilot',
    'Anthropic',
    'OpenAI',
    'xAI',
    'Fireworks',
  ]);
  await expect(page.getByRole('button', { name: 'Fewer providers' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  // Each provider Visor offers wears its own mark; DeepSeek, which it doesn't, its initial.
  await expect(page.locator('.provider-mark svg')).toHaveCount(7);
});

test('adding a key opens the sheet that asks for it', async ({ page, openFixture }) => {
  await openModels(page, openFixture);
  await page.getByRole('button', { name: 'More providers (4)' }).click();
  await page.getByRole('button', { name: 'Add a key for Fireworks' }).click();

  const sheet = page.getByRole('dialog', { name: 'Add your Fireworks key' });

  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel('API key')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save key' })).toBeDisabled();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every provider is a row with buttons a finger can hit', async ({ page, openFixture }) => {
    await openModels(page, openFixture);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.provider-tile').first()).toBeVisible();

    for (const button of await page.locator('.provider-tile .button').all()) {
      const size = await button.boundingBox();

      expect(Math.round(size?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }

    const tiles = await page.locator('.provider-tile').all();

    const widths = await Promise.all(
      tiles.map(async (tile) => (await tile.boundingBox())?.width ?? 0),
    );

    expect(new Set(widths.map(Math.round)).size).toBe(1);
  });
});
