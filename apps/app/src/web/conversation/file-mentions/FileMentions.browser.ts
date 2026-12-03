import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import { z } from 'zod';

const sentSchema = z.object({
  content: z.string().optional(),
  folder: z.string().optional(),
  fileMentions: z.array(z.object({ folder: z.string(), path: z.string() })).optional(),
});

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string; styles?: boolean }) => Promise<void>,
  search = '',
) => {
  await openFixture(new URL('./FileMentions.fixture.tsx', import.meta.url), {
    search,
    styles: false,
  });
  await page.locator('.cm-content').focus();
};

const content = (page: Page) => page.locator('.cm-content');

const menu = (page: Page) => page.locator('[aria-label="Mentions"]');

const options = (page: Page) => menu(page).locator('[role=option] [data-mention=file]');

const optionPaths = (page: Page) =>
  options(page).evaluateAll((chips) => chips.map((chip) => chip.getAttribute('title')));

const option = (page: Page, path: string) => options(page).and(page.locator(`[title="${path}"]`));

const chip = (page: Page, path: string) =>
  page.locator(`.cm-content [data-mention="file"][title="${path}"]`);

const anyChip = (page: Page) => page.locator('.cm-content [data-mention="file"]');

const dataset = (page: Page, name: string) =>
  page.evaluate((key) => document.body.dataset[key], name);

const sends = async (page: Page) => (await dataset(page, 'sends')) ?? '0';

const sent = async (page: Page) =>
  sentSchema.parse(JSON.parse((await dataset(page, 'sent')) ?? 'null'));

const fixtureButton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

// The fixture's buttons stand in for a change made elsewhere, not a press on the page, which would
// close the menu; so they're clicked without a pointer, and focus goes back to the composer.
const pressFixture = async (page: Page, name: string) => {
  await fixtureButton(page, name).dispatchEvent('click');
  await content(page).focus();
};

test('includes selected file context in the message, with keyboard selection, cancellation and no accidental send', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.keyboard.insertText('Read @app');
  await expect(option(page, 'a/app.ts')).toBeAttached();

  const controls = await content(page).getAttribute('aria-controls');

  expect(controls).toBe(await menu(page).getAttribute('id'));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(chip(page, 'a/app-second.ts')).toBeAttached();
  expect(await sends(page)).toBe('0');
  await page.keyboard.insertText('@none');
  await expect(
    page.getByText('No instances, subagents, models or indexed files match.'),
  ).toBeAttached();

  await page.keyboard.press('Enter');
  await expect(content(page)).toHaveText(/@none$/);
  expect(await sends(page)).toBe('0');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => sends(page)).toBe('1');

  expect((await sent(page)).content).toBe('Read @a/app-second.ts @none');
  expect((await sent(page)).fileMentions).toEqual([
    { folder: '/project-a', path: 'a/app-second.ts' },
  ]);
  await expect(chip(page, 'a/app-second.ts')).toHaveCount(0);

  await page.keyboard.insertText('@first');
  await expect(option(page, 'a/first.ts')).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(chip(page, 'a/first.ts')).toBeAttached();
  expect(await sends(page)).toBe('1');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('Never mind');
  await page.keyboard.press('Enter');
  await expect.poll(() => sends(page)).toBe('2');
  expect(await sent(page)).toMatchObject({ content: 'Never mind', fileMentions: [] });
});

const DEBOUNCE_MS = 150;
const SLOW_SEARCH_MS = 550;

const holdTime = async (page: Page) => {
  const start = new Date('2026-01-01T09:00:00Z');

  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
};

const searches = async (page: Page) =>
  z.array(z.string()).parse(JSON.parse((await dataset(page, 'searches')) ?? '[]'));

const searchFor = async (page: Page) => {
  const before = (await searches(page)).length;

  await page.clock.runFor(DEBOUNCE_MS);
  await expect.poll(async () => (await searches(page)).length).toBe(before + 1);
};

// Moves time on a few milliseconds at a time, well inside the menu's wait, until the answer shows:
// the search answers on a timer, and the query cache hands it on with another.
const untilShown = (page: Page, path: string) =>
  expect
    .poll(async () => {
      await page.clock.runFor(5);

      return option(page, path).count();
    })
    .toBe(1);

test('debounces FFF requests and never selects late results from a previous query or directory', async ({
  page,
  openFixture,
}) => {
  await holdTime(page);
  await open(page, openFixture);

  for (const text of ['@', 'a', 'p', 'p']) await page.keyboard.insertText(text);

  await searchFor(page);
  await untilShown(page, 'a/app.ts');
  expect(await searches(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('@slow');
  await searchFor(page);
  expect((await searches(page)).at(-1)).toContain('slow');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText('new');
  await expect(content(page)).toHaveText('@slonew');
  expect(await optionPaths(page)).toEqual([]);
  await page.keyboard.press('Enter');
  await searchFor(page);
  await untilShown(page, 'a/slonew.ts');
  expect(await sends(page)).toBe('0');
  await fixtureButton(page, 'Switch directory').dispatchEvent('click');
  expect(await optionPaths(page)).toEqual([]);
  await searchFor(page);
  await untilShown(page, 'b/slonew.ts');
  await page.clock.runFor(SLOW_SEARCH_MS);
  await expect
    .poll(async () => (await dataset(page, 'completed')) ?? '')
    .toContain('/project-a:slow');
  await page.clock.runFor(DEBOUNCE_MS);
  expect(await optionPaths(page)).toEqual(['b/slonew.ts', 'b/slonew-second.ts']);
  await content(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect.poll(() => sends(page)).toBe('1');
  expect((await sent(page)).fileMentions).toEqual([{ folder: '/project-b', path: 'b/slonew.ts' }]);
});

test('preserves modified Enter/Tab editing and focus, and honors a remapped picker close key', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.keyboard.insertText('@app');
  await expect(option(page, 'a/app.ts')).toBeAttached();
  await page.keyboard.press('Control+Enter');
  await expect(menu(page)).toHaveCount(1);
  await expect(anyChip(page)).toHaveCount(0);
  expect(await sends(page)).toBe('0');
  await page.keyboard.press('Shift+Tab');
  await expect(content(page)).not.toBeFocused();
  await expect(anyChip(page)).toHaveCount(0);
  await pressFixture(page, 'Remap close');
  await expect(menu(page)).toHaveCount(1);
  await page.keyboard.press('Control+g');
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.insertText('x');
  await expect(option(page, 'a/appx.ts')).toBeAttached();
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cm-content .cm-line')).toHaveCount(2);
  await expect(anyChip(page)).toHaveCount(0);
  expect(await sends(page)).toBe('0');
});

test('includes files in a new project chat and drops references when its selected project changes', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, '?new=1');
  await page.keyboard.insertText('@app');
  await expect(option(page, 'a/app.ts')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'a/app.ts')).toBeAttached();
  await pressFixture(page, 'Switch directory');
  await expect(anyChip(page)).toHaveCount(0);
  await pressFixture(page, 'Original directory');
  await expect(anyChip(page)).toHaveCount(0);
  await page.keyboard.insertText('@main');
  await expect(option(page, 'a/main.ts')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'a/main.ts')).toBeAttached();
  await pressFixture(page, 'No project');
  await expect(anyChip(page)).toHaveCount(0);
  await page.keyboard.insertText('@none');
  await expect(content(page)).toHaveText(/@none$/);
  await expect(menu(page)).toHaveCount(0);
  await expect(anyChip(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await pressFixture(page, 'Switch directory');
  await page.keyboard.insertText('@next');
  await expect(option(page, 'b/next.ts')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'b/next.ts')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect.poll(() => dataset(page, 'created')).toBe('chat-1');
  expect(await sent(page)).toMatchObject({
    folder: '/project-b',
    fileMentions: [{ folder: '/project-b', path: 'b/next.ts' }],
  });
});
