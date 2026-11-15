import type { Page } from '@playwright/test';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';
import { themeCss } from '@visor/ui/themes/css';

// How a conversation looks: the owner's messages on the right when they ask for that in
// Appearance, and the model's own pet walking over "thinking" when pets are on.

const main = (page: Page) => page.locator('main .conversation-panel');

// The device's saved choices, as Appearance leaves them.
const choose = (page: Page, choices: Record<string, boolean>) =>
  page.addInitScript((state) => {
    localStorage.setItem('visor:preferences:app', JSON.stringify({ state, version: 1 }));
  }, choices);

const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('./ConversationOpen.fixture.tsx', import.meta.url));
  await expect(main(page).getByText('a message 39', { exact: true })).toBeAttached();
};

const thinks = (page: Page, provider: string) =>
  page.evaluate(`window.modelThinks(${JSON.stringify(provider)})`);

const box = async (page: Page, selector: string) => {
  const found = await main(page).locator(selector).last().boundingBox();

  if (!found) throw new Error(`${selector} has no box.`);

  return found;
};

test("the owner's messages sit on the left, beside replies, until Appearance says otherwise", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  const [mine, reply] = [
    await box(page, '.message-user .message-avatar'),
    await box(page, '.message-assistant .message-avatar'),
  ];

  expect(mine.x).toBe(reply.x);
});

test("with messages on opposite sides, the owner's are on the right and replies stay left", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.evaluate('window.messagesTakeSides()');
  await expect(main(page).locator('[data-message-sides]')).toBeAttached();

  const [mine, bubble, reply, row] = [
    await box(page, '.message-user .message-avatar'),
    await box(page, '.message-user .message-body'),
    await box(page, '.message-assistant .message-avatar'),
    await box(page, '.message-user'),
  ];

  // The avatar ends the row, the bubble sits against it and leaves the reply's side clear.
  expect(mine.x + mine.width).toBeCloseTo(row.x + row.width, 0);
  expect(bubble.x + bubble.width).toBeLessThan(mine.x);
  expect(bubble.width).toBeLessThanOrEqual(row.width * 0.78 + 1);
  expect(bubble.x).toBeGreaterThan(reply.x + reply.width);
  expect(reply.x).toBe(row.x);
});

for (const [provider, family, title] of [
  ['anthropic', 'claude', 'Clawd on the move'],
  ['openai-codex', 'codex', 'Codex on the move'],
  ['github-copilot', 'copilot', 'Copilot flying high'],
] as const) {
  test(`a thinking ${provider} model's pet walks along the top of the heading`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await thinks(page, provider);

    const working = main(page).getByRole('status').filter({ hasText: 'thinking' });
    const pet = working.locator('.working-pet');
    const heading = working.locator('.message-heading');

    await expect(pet).toHaveAttribute('data-family', family);
    await expect(pet).toHaveAttribute('title', title);
    await expect(pet.locator('img')).toHaveJSProperty('complete', true);
    // Visor's own mark stays where it was, and the label reads a size up from the other notes.
    await expect(working.locator('.agent-avatar')).toBeVisible();
    await expect(working.locator('.working-label')).toHaveCSS('font-size', '14px');

    const [first, words] = [await pet.boundingBox(), await heading.boundingBox()];

    if (!first || !words) throw new Error('The pet or the heading has no box.');

    // On top of the words, within their width, and on the move.
    expect(first.width).toBe(22);
    expect(first.y).toBeLessThan(words.y);
    expect(first.x).toBeGreaterThanOrEqual(words.x - 1);
    expect(first.x + first.width).toBeLessThanOrEqual(words.x + words.width + 1);
    await expect.poll(async () => (await pet.boundingBox())?.x).not.toBe(first.x);
  });
}

test.describe('with motion reduced', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the pet stands still at the start of the heading', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await thinks(page, 'anthropic');

    const working = main(page).getByRole('status').filter({ hasText: 'thinking' });
    const pet = working.locator('.working-pet');

    await expect(pet.locator('img')).toHaveJSProperty('complete', true);
    expect(await pet.evaluate((element) => element.parentElement?.getAnimations().length)).toBe(0);
    expect((await pet.boundingBox())?.x).toBe(
      (await working.locator('.message-heading').boundingBox())?.x,
    );
  });
});

test('with pets off, thinking shows no pet', async ({ page, openFixture }) => {
  await choose(page, { pets: false });
  await open(page, openFixture);
  await thinks(page, 'anthropic');

  const working = main(page).getByRole('status').filter({ hasText: 'thinking' });

  await expect(working.locator('.agent-avatar')).toBeVisible();
  await expect(working.locator('.working-pet')).toHaveCount(0);
});

// A theme's palette over the page, as Appearance applies it.
const applyTheme = async (page: Page, id: string) => {
  const theme = BUILT_IN_THEMES.find((each) => each.id === id);

  if (!theme) throw new Error(`No ${id} theme.`);

  await page.addStyleTag({ content: themeCss(theme) });
};

for (const theme of ['one-dark', 'github-light'])
  for (const width of [1280, 390])
    test(`a linked instance's report wears its badge, the avatars' size, at ${width}px in ${theme}`, async ({
      page,
      openFixture,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, openFixture);
      await applyTheme(page, theme);
      await page.getByRole('button', { name: 'Reports chat' }).click();

      const cake = main(page).locator('.message-agent-report').filter({ hasText: 'Cake' });
      const badge = cake.locator('.message-avatar .instance-badge');

      await expect(cake).toHaveCount(1);
      // Cake's server icon on Cake's color, as the switcher and its mention chip draw it.
      await expect(badge.locator('svg.lucide-server')).toBeVisible();
      await expect(badge).toHaveCSS('background-color', 'rgb(197, 134, 192)');
      // A subagent's report keeps its robot.
      await expect(
        main(page)
          .locator('.message-agent-report')
          .filter({ hasText: 'Reviewer' })
          .locator('.agent-avatar svg.lucide-bot'),
      ).toBeVisible();

      const [report, reply] = [
        await badge.boundingBox(),
        await main(page).locator('.message-assistant .message-avatar').boundingBox(),
      ];

      if (!report || !reply) throw new Error('An avatar has no box.');

      expect(report.width).toBeCloseTo(reply.width, 0);
      expect(report.height).toBeCloseTo(reply.height, 0);
      expect(report.x).toBeCloseTo(reply.x, 0);
    });

test("a report shows once, and the agent's quiet end draws nothing after it", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.getByRole('button', { name: 'Reports chat' }).click();
  await expect(main(page).getByText('Cake picks the Away Carry-On.')).toHaveCount(1);
  await expect(main(page).getByRole('link', { name: 'Open it on Cake' })).toHaveCount(1);
  await expect(main(page).locator('.message-assistant')).toHaveCount(1);
  await expect(main(page).locator('.tool-batch')).toHaveCount(0);
});
