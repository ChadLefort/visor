import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

// `{` and `}` are Shift and a bracket key, as typed.
const KEYS: Record<string, string> = {
  '{': 'Shift+BracketLeft',
  '}': 'Shift+BracketRight',
  G: 'Shift+G',
};

const press = (page: Page, key: string) => page.keyboard.press(KEYS[key] ?? key);

// Rows have an icon button inside them, which has no text of its own.
const focused = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const focusRow = (page: Page, text: string) =>
  page
    .locator('[role=row], [role=option], button')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .focus();

// Each press of `key` lands on the next of `expected`.
const steps = async (page: Page, key: string, expected: readonly string[]) => {
  for (const text of expected) {
    await press(page, key);
    await focused(page, text);
  }
};

const inMenu = (page: Page) => expect(page.locator('[role=menu]:focus-within')).toBeAttached();

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./Sections.fixture.tsx', import.meta.url), { styles: false });
  await expect(page.locator('#assigned')).toBeAttached();
});

test('j and k cross lists, Show more and folded sections in both directions', async ({ page }) => {
  await focusRow(page, 'Needs one');

  await steps(page, 'j', [
    'Needs two',
    'Show 2 more',
    'Tickets',
    'Ticket one',
    'Ticket two',
    'Snoozed',
    'Assigned',
    'Assigned one',
    'Assigned two',
    'Assigned two',
  ]);

  await steps(page, 'k', [
    'Assigned one',
    'Assigned',
    'Snoozed',
    'Ticket two',
    'Ticket one',
    'Tickets',
    'Show 2 more',
    'Needs two',
    'Needs one',
    'Needs you',
    'Needs you',
  ]);

  // Stepping moves focus without picking rows, as the grids' own arrow keys would.
  await expect(page.locator('[aria-selected=true]')).toHaveCount(0);
});

test('a row’s own buttons step on to the next row, and a count moves that many', async ({
  page,
}) => {
  await page.getByLabel('Pin Ticket one', { exact: true }).focus();
  await press(page, 'j');
  await focused(page, 'Ticket two');
  await focusRow(page, 'Needs one');
  await typeSequence(page, '4j');
  await focused(page, 'Ticket one');
});

test('} and { jump between sections, and gg and G to the pane’s ends', async ({ page }) => {
  await focusRow(page, 'Needs two');
  await steps(page, '}', ['Ticket one', 'Snoozed', 'Assigned one', 'Assigned one']);
  await steps(page, '{', ['Snoozed', 'Ticket one', 'Needs one', 'Needs one']);
  await press(page, 'G');
  await focused(page, 'Assigned two');
  await typeSequence(page, 'gg');
  await focused(page, 'Needs you');
});

test('row and section motions stop at marked pane boundaries inside main-content', async ({
  page,
}) => {
  await focusRow(page, 'First one');
  await steps(page, 'j', ['First two', 'First two']);
  await steps(page, '}', ['First one', 'First one']);
  await press(page, 'G');
  await focused(page, 'First two');
  await typeSequence(page, 'gg');
  await focused(page, 'First one');

  await focusRow(page, 'Second two');
  await steps(page, 'k', ['Second one', 'Second one']);
  await steps(page, '{', ['Second one', 'Second one']);
});

test('typing and an open menu keep their keys', async ({ page }) => {
  await page.locator('#input').focus();

  for (const key of 'jk}{Ggg') await press(page, key);

  await expect(page.locator('#input')).toHaveValue('jk}{Ggg');

  await page.locator('#menu-trigger').focus();
  await press(page, 'Enter');
  await inMenu(page);
  await press(page, 'j');
  await focused(page, 'Second action');
  await press(page, '}');
  await press(page, 'G');
  await inMenu(page);
});
