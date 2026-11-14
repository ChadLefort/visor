import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

// How a conversation looks: the owner's messages on the right when they ask for that in
// Appearance, and the model's own pet beside "thinking" when pets are on.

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
  ['anthropic', 'claude', 'Clawd deep in thought'],
  ['openai-codex', 'codex', 'Codex deep in thought'],
  ['github-copilot', 'copilot', 'Copilot flying high'],
] as const) {
  test(`a thinking ${provider} model shows its pet beside the label`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await thinks(page, provider);

    const working = main(page).getByRole('status').filter({ hasText: 'thinking' });
    const pet = working.locator('.working-pet');

    await expect(pet).toHaveAttribute('data-family', family);
    await expect(pet).toHaveAttribute('title', title);
    await expect(pet.locator('img')).toHaveJSProperty('complete', true);
    expect((await pet.boundingBox())?.width).toBe(22);
    // Visor's own mark stays where it was.
    await expect(working.locator('.agent-avatar')).toBeVisible();
    // The label reads a size up from the heading's other notes.
    await expect(working.locator('.working-label')).toHaveCSS('font-size', '14px');
  });
}

test('with pets off, thinking shows no pet', async ({ page, openFixture }) => {
  await choose(page, { pets: false });
  await open(page, openFixture);
  await thinks(page, 'anthropic');

  const working = main(page).getByRole('status').filter({ hasText: 'thinking' });

  await expect(working.locator('.agent-avatar')).toBeVisible();
  await expect(working.locator('.working-pet')).toHaveCount(0);
});
