import type { Page } from '@playwright/test';
import type { ModelCatalog, ModelVisibility } from '@visor/shared/conversation';
import type { ChosenModels } from '@visor/shared/models/model-preferences';
import { isOffered } from '@visor/shared/models/model-preferences';
import type { ModelOption } from '@visor/shared/types';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { openSettings } from './settings-layout.fixture';
import { fakeSettings } from './settings-server.fixture';

// Settings, Models in the picker: a provider offers all of its models or only the chosen ones, and
// the pickers follow, keeping the model in use in its list.

const model = (provider: string, id: string, name: string): ModelOption => ({
  provider,
  id,
  name,
  contextWindow: 200_000,
  thinkingLevels: ['off', 'high'],
});

const MODELS = [
  model('anthropic', 'claude-opus-5-5', 'Claude Opus 5.5'),
  model('anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5'),
  model('anthropic', 'claude-haiku-5-5', 'Claude Haiku 5.5'),
  model('openai', 'gpt-6-astra', 'GPT-6 Astra'),
  model('openai', 'gpt-6-luna', 'GPT-6 Luna'),
];

/** The backend's side: which models the pickers offer, as one provider's choice at a time. */
const pickerBackend = () => {
  let chosen: ChosenModels = {};
  const posts: unknown[] = [];

  const visibility = (): ModelVisibility => ({ models: MODELS, chosen, source: 'visor' });

  const catalog = (): ModelCatalog => ({
    models: MODELS.filter((each) => isOffered(chosen, each)),
    hidden: MODELS.filter((each) => !isOffered(chosen, each)),
    preferences: { favorites: [] },
    runnable: MODELS.map((each) => `${each.provider}/${each.id}`),
    availability: 'available',
    workspace: { path: null, branch: null },
  });

  const choose = async (request: Request) => {
    const change = (await request.json()) as { provider: string; chosen: string[] | null };
    const { [change.provider]: _replaced, ...rest } = chosen;

    posts.push(change);
    chosen = change.chosen ? { ...rest, [change.provider]: change.chosen } : rest;

    return Response.json(visibility());
  };

  const handleRequest = (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/model-visibility' && request.method === 'POST') return choose(request);

    if (pathname === '/api/model-visibility') return Response.json(visibility());

    if (pathname === '/api/models/available') return Response.json(catalog());

    return undefined;
  };

  return { handleRequest, posts };
};

const openModels = async (page: Page, openFixture: OpenFixture) => {
  const backend = pickerBackend();

  // The default model is Opus, which the test then leaves out of the pickers.
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, provider: 'anthropic', model: 'claude-opus-5-5' },
  });

  await openSettings(
    page,
    openFixture,
    '/settings/models',
    (request) => backend.handleRequest(request) ?? settings.handleRequest(request),
  );

  return backend;
};

const provider = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Models in the picker' }).locator(`[data-provider="${name}"]`);

test('a provider offers all its models, or only the chosen ones, saved as each changes', async ({
  page,
  openFixture,
}) => {
  const backend = await openModels(page, openFixture);
  const anthropic = provider(page, 'anthropic');

  await expect(anthropic).toContainText('3 of 3 shown');
  await expect(anthropic).toContainText('Every model, including ones anthropic adds later.');
  await expect(anthropic.getByRole('switch')).toHaveCount(0);

  await anthropic.locator('.segment', { hasText: 'Only chosen' }).click();
  await expect(anthropic.getByRole('switch')).toHaveCount(3);
  await expect(anthropic.getByRole('switch', { checked: true })).toHaveCount(3);
  await expect(anthropic).toContainText('New models from anthropic stay hidden');

  await anthropic.getByText('Claude Opus 5.5').click();
  await expect(anthropic).toContainText('2 of 3 shown');
  await expect
    .poll(() => backend.posts)
    .toEqual([
      {
        provider: 'anthropic',
        chosen: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
      },
      { provider: 'anthropic', chosen: ['claude-sonnet-5-5', 'claude-haiku-5-5'] },
    ]);

  // Searching leaves only the providers with a match, and only matching switches.
  await page.getByRole('searchbox', { name: 'Filter models' }).fill('sonnet');
  await expect(provider(page, 'openai')).toHaveCount(0);
  await expect(anthropic.getByRole('switch')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Filter models' }).fill('');

  await anthropic.locator('.segment', { hasText: 'All models' }).click();
  await expect(anthropic).toContainText('3 of 3 shown');
  await expect.poll(() => backend.posts.at(-1)).toEqual({ provider: 'anthropic', chosen: null });
});

test('the picker offers only the shown models, and keeps the one in use tagged hidden', async ({
  page,
  openFixture,
}) => {
  await openModels(page, openFixture);

  const anthropic = provider(page, 'anthropic');

  await anthropic.locator('.segment', { hasText: 'Only chosen' }).click();
  await anthropic.getByText('Claude Opus 5.5').click();
  await anthropic.getByText('Claude Haiku 5.5').click();
  await expect(anthropic).toContainText('1 of 3 shown');

  await page.getByRole('button', { name: /^Default model:/ }).click();

  const dialog = page.getByRole('dialog');
  const rows = dialog.locator('.model-row');

  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: 'Claude Haiku 5.5' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'Claude Opus 5.5' }).locator('.model-hidden-tag')).toHaveText(
    'hidden',
  );
  await expect(dialog.locator('.model-picker-count')).toHaveText('4 of 4 models');

  await dialog.getByRole('link', { name: 'Choose models' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-setting-id="models.picker"]')).toBeInViewport();
});

test('on a wide page, a provider name sits on the same line as its count and choice', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1920, height: 1200 });
  await openModels(page, openFixture);

  const head = provider(page, 'anthropic').locator('.picker-provider-head');

  await expect(head).toContainText('3 of 3 shown');

  const centers = await head.evaluate((element) =>
    ['.picker-provider-name', '.settings-panel-count', '.segmented'].map((selector) => {
      const box = element.querySelector(selector)!.getBoundingClientRect();

      return box.top + box.height / 2;
    }),
  );

  for (const center of centers) expect(center).toBeCloseTo(centers[2]!, 0);
});

// The focused input's accessible name: a choice's label or a switch's.
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;

    if (!(active instanceof HTMLInputElement)) return active?.tagName ?? null;

    return (
      active.getAttribute('aria-label') ??
      active.closest('label')?.textContent?.trim() ??
      active.value
    );
  });

test('with Vim, j and k step through the choices and switches, and Space works them', async ({
  page,
  openFixture,
}) => {
  const backend = await openModels(page, openFixture);
  const filter = page.getByRole('searchbox', { name: 'Filter models' });

  await expect(provider(page, 'openai')).toBeVisible();
  await page.evaluate('setVimMode(true)');

  // From the filter, Esc and Ctrl+J land on the first provider's first choice.
  await filter.focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+j');
  await expect.poll(() => focused(page)).toBe('All models');

  await page.keyboard.press('j');
  await expect.poll(() => focused(page)).toBe('Only chosen');
  await page.keyboard.press(' ');
  await expect(provider(page, 'anthropic').getByRole('switch')).toHaveCount(3);

  await page.keyboard.press('j');
  await expect.poll(() => focused(page)).toBe('Show Claude Opus 5.5 (anthropic) in the picker');
  await page.keyboard.press(' ');
  await expect(provider(page, 'anthropic')).toContainText('2 of 3 shown');
  await expect
    .poll(() => backend.posts.at(-1))
    .toEqual({ provider: 'anthropic', chosen: ['claude-sonnet-5-5', 'claude-haiku-5-5'] });

  // } and { jump between providers; k steps back up.
  await page.keyboard.press('}');
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.querySelector('[data-provider="openai"]')?.contains(document.activeElement),
      ),
    )
    .toBe(true);
  await page.keyboard.press('k');
  await expect.poll(() => focused(page)).toBe('Show Claude Haiku 5.5 (anthropic) in the picker');

  // Ctrl+K goes back up to the filter.
  await page.keyboard.press('Control+k');
  await expect(filter).toBeFocused();
});
