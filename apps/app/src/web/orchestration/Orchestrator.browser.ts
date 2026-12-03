import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { repositoryAnswer } from './instances-data.fixture';

// Where the card and the panel sit, what fits a phone and Vim's panes need a browser;
// SplitCard.test.tsx and RunsPanel.test.tsx cover what they send.

const card = (page: Page) => page.getByRole('region', { name: /Split into|More runs/ });

const notHere = () => Response.json({ error: 'Not in this fixture.' }, { status: 404 });

const open = async (
  page: Page,
  openFixture: OpenFixture,
  search = '',
  handleRequest: (request: Request) => Response | undefined = notHere,
) => {
  await fakeBackend(page, handleRequest);
  await openFixture(new URL('./Orchestrator.fixture.tsx', import.meta.url), { search });
  await expect(card(page)).toBeVisible();
};

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: width < 760 });

    test(`the split sits above the composer and fits without scrolling sideways at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture);
      await expect(card(page).getByRole('button', { name: 'Start 3 conversations' })).toBeVisible();

      const [above, composer] = await Promise.all([
        card(page).boundingBox(),
        page.locator('.composer').boundingBox(),
      ]);

      expect(above && composer && above.y + above.height <= composer.y).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );

      if (width >= 760) return;

      const heights = await card(page)
        .locator('button')
        .evaluateAll((buttons) =>
          buttons
            .filter((button) => button.checkVisibility())
            .map((button) => button.getBoundingClientRect().height),
        );

      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    });

    test(`the longest split under way leaves the composer on screen at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, '?more&full');
      await expect(card(page).getByRole('button', { name: 'Start 12 more' })).toBeVisible();
      await expect(page.locator('.composer')).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Add a run' })).toBeInViewport();
    });

    test(`a split under way lists its runs first in the details and offers the new ones as more at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, '?more');
      await expect(card(page).getByRole('button', { name: 'Start 3 more' })).toBeVisible();

      const runs = page.getByRole('group', { name: /^Runs/ });

      await expect(runs.getByRole('link')).toHaveText([
        'Remove the old cache',
        'Write the notes',
        'Write the migration notes',
      ]);
      await expect(runs.getByText('Implement · asks a question')).toBeVisible();
      await page.getByRole('button', { name: 'Add a run' }).click();
      await expect(page.locator('.cm-content')).toHaveText('Add a run: ');
      await expect(page.locator('.cm-content')).toBeFocused();
    });
  });
}

test('Add a run goes in front of a half-typed message and keeps it', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?more');
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('and port the fixtures to Studio');
  await page.getByRole('button', { name: 'Add a run' }).click();
  await expect(page.locator('.cm-content')).toHaveText(
    'Add a run: and port the fixtures to Studio',
  );
  await expect(page.locator('.cm-content')).toBeFocused();
});

test('Ctrl+J reaches the runs and then the split, as panes of their own', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?more&vim');
  await page.getByRole('region', { name: 'Conversation messages' }).focus();

  const within = (locator: ReturnType<Page['locator']>) =>
    locator.evaluate((node) => node.contains(document.activeElement));

  const reached = { runs: false, split: false };

  for (let step = 0; step < 6 && !reached.split; step++) {
    await page.keyboard.press('Control+j');
    reached.runs ||= await within(page.locator('.progress-group'));
    reached.split ||= await within(card(page));
  }

  expect(reached).toEqual({ runs: true, split: true });
});

const GLADOS = 'https://glados.example.test';

test("a part on an instance that doesn't answer holds Start until it answers again", async ({
  page,
  openFixture,
}) => {
  const answer = { online: false, repository: 'unknown', canClone: false };

  const handleRequest = (request: Request) =>
    new URL(request.url).pathname === '/api/link/repository'
      ? Response.json({
          ...repositoryAnswer,
          instances: repositoryAnswer.instances.map((item) =>
            item.url === GLADOS ? { ...item, ...answer } : item,
          ),
        })
      : notHere();

  await page.clock.install();
  await open(page, openFixture, `?linked&on=${encodeURIComponent(GLADOS)}`, handleRequest);

  const start = card(page).getByRole('button', { name: 'Start 3 conversations' });
  const away = "GLaDOS didn't answer. Wait until it does, or pick another instance.";

  await expect(card(page).getByRole('status')).toHaveText(
    `"Update the loader tests" can't start yet. ${away}`,
  );
  await expect(card(page).locator('.split-line').last()).toContainText(away);
  await expect(start).toBeDisabled();

  Object.assign(answer, { online: true, repository: 'missing', canClone: true });
  await page.clock.runFor(16_000);

  await expect(start).toBeEnabled();
  await expect(card(page).getByRole('status')).toHaveCount(0);
  await expect(card(page).locator('.split-line').last()).toContainText(
    'GLaDOS clones github.com/acme/chambers first, then starts the run.',
  );
});

test('a part on an instance with no checkout and no clone folder holds Start, saying how to fix it', async ({
  page,
  openFixture,
}) => {
  const handleRequest = (request: Request) =>
    new URL(request.url).pathname === '/api/link/repository'
      ? Response.json({
          ...repositoryAnswer,
          instances: repositoryAnswer.instances.map((item) =>
            item.url === GLADOS
              ? { ...item, online: true, repository: 'missing', canClone: false }
              : item,
          ),
        })
      : notHere();

  await page.clock.install();
  await open(page, openFixture, `?linked&on=${encodeURIComponent(GLADOS)}`, handleRequest);
  await page.clock.runFor(16_000);

  await expect(card(page).getByRole('status')).toContainText(
    "GLaDOS hasn't got github.com/acme/chambers and can't clone it. Add it as a project on GLaDOS, or set a Clone folder in GLaDOS's Settings, Projects. Or pick another instance.",
  );
  await expect(card(page).getByRole('button', { name: 'Start 3 conversations' })).toBeDisabled();
});
