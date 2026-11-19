import type { Page } from '@playwright/test';
import { expect, sheetSettled, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ChoiceMenus.fixture.tsx', import.meta.url));
  await expect(page.locator('button').first()).toBeAttached();
});

const button = (page: Page, label: string) => page.locator(`button[aria-label="${label}"]`);

const sheet = (page: Page) => page.locator('.bottom-sheet');

// A sheet that has slid in, all of it on screen, and holds focus.
const shown = async (page: Page) => {
  await sheetSettled(page);
  await expect
    .poll(() => sheet(page).evaluate((element) => element.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) + 1);
};

const hidden = (page: Page) => expect(sheet(page)).toHaveCount(0);

const search = async (page: Page, value: string) => {
  await expect(page.locator('input:focus')).toBeAttached();
  await page.keyboard.insertText(value);
};

const pick = (
  page: Page,
  text: string,
  role: 'menuitem' | 'menuitemcheckbox' | 'option' = 'menuitem',
) => page.getByRole(role).filter({ hasText: text }).click();

const MutationSchema = z.object({ body: z.unknown() });

// The last change the fixture's backend took.
const mutation = async (page: Page) => {
  const stored = await page.locator('body').getAttribute('data-mutation');

  return stored ? MutationSchema.parse(JSON.parse(stored)).body : undefined;
};

const ASSIGNEE = 'Assignee: Unassigned. Change assignee';
const PICKED = 'Assignee: Person 39. Change assignee';

const fits = (page: Page, expression: string) =>
  expect(page.evaluate(expression)).resolves.toBe(true);

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 740 }, isMobile: true });

  test.describe('with motion', () => {
    test.use({ reducedMotion: 'no-preference' });

    test('mobile assignee search focuses after normal sheet entry and restores focus after selection', async ({
      page,
    }) => {
      await button(page, ASSIGNEE).click();
      await shown(page);
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await search(page, 'Person 39');
      await fits(
        page,
        `(() => {
          const row = document.querySelector('[role=menuitem][data-key="person-39"]');
          const avatar = row.firstElementChild.getBoundingClientRect();
          const label = row.querySelector('[slot=label]').getBoundingClientRect();
          return avatar.width > 0 && avatar.right + 7 <= label.left;
        })()`,
      );
      await pick(page, 'Person 39');
      await hidden(page);
      await expect.poll(() => mutation(page)).toEqual({ accountId: 'person-39' });
      // The pick shows on the button at once, and focus comes back to it.
      await expect(button(page, PICKED)).toBeFocused();
    });
  });

  test('mobile status and linked-work choices use sheets and retain selection behavior', async ({
    page,
  }) => {
    await button(page, 'Status: Open. Change status').click();
    await shown(page);
    await fits(
      page,
      `Array.from(document.querySelectorAll('.bottom-sheet [role=menuitem]')).every(row => {
        const dot = row.querySelector('.status-label').getBoundingClientRect();
        const label = row.querySelector('[slot=label]').getBoundingClientRect();
        return dot.right + 7 <= label.left && Math.abs(dot.top + dot.height / 2 - label.top - label.height / 2) < 1;
      })`,
    );
    await fits(
      page,
      `(() => {
        const description = document.querySelector('.bottom-sheet [slot=description]');
        const label = description.parentElement.querySelector('[slot=label]').getBoundingClientRect();
        const detail = description.getBoundingClientRect();
        return Math.abs(label.left - detail.left) < 1 && detail.top >= label.bottom;
      })()`,
    );
    await pick(page, 'Status 39');
    await hidden(page);
    await expect.poll(() => mutation(page)).toEqual({ id: 'status-39' });
    // The trigger stays focusable while the move is pending, so focus comes back to it.
    await expect(page.locator('.issue-status-button')).toBeFocused();
    await button(page, 'Link a chat').first().click();
    await shown(page);
    await search(page, 'Conversation 39');
    await pick(page, 'Conversation 39', 'menuitemcheckbox');
    await expect.poll(() => mutation(page)).toEqual({ pullRequest: 'https://example.test/pull/1' });
    // The picker stays open to link more, until its sheet is closed.
    await page.getByRole('button', { name: 'Close link a chat' }).click();
    await hidden(page);
    await button(page, 'Start a chat').first().click();
    await shown(page);
    await fits(
      page,
      `(() => {
        const title = document.querySelector('.bottom-sheet-heading h2').getBoundingClientRect();
        const rows = Array.from(document.querySelectorAll('.menu-option-plain'));
        return rows.length > 0 && rows.every(row =>
          Array.from(row.querySelectorAll('[slot]')).every(text =>
            Math.abs(text.getBoundingClientRect().left - title.left) < 1
          ) && row.getBoundingClientRect().height >= 44
        );
      })()`,
    );
    await expect(sheet(page)).toContainText('/second/repository');
    await page.keyboard.press('Escape');
    await hidden(page);
  });

  test('an issue chat can start plain or in any project', async ({ page }) => {
    await button(page, 'Start a chat').nth(1).click();
    await shown(page);
    await expect(page.locator('.bottom-sheet [role=menuitem] [slot=label]')).toHaveText([
      'Chat',
      'repository',
      'repository',
    ]);
  });
});

test.describe('on a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 740 }, isMobile: true });

  test('narrow reviewer and label pickers keep searchable options within a sheet', async ({
    page,
  }) => {
    await button(page, 'Request a reviewer').click();
    await shown(page);
    await search(page, 'reviewer-39');
    await pick(page, 'reviewer-39', 'option');
    await shown(page);
    await expect(page.locator('[role="option"][data-key="reviewer-39"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect.poll(() => mutation(page)).toEqual({ action: 'request', login: 'reviewer-39' });
    await button(page, 'Close request a reviewer').click();
    await hidden(page);
    await button(page, 'Edit labels').click();
    await shown(page);
    await fits(
      page,
      `(() => {
        const title = document.querySelector('.bottom-sheet-heading h2').getBoundingClientRect();
        return Array.from(document.querySelectorAll('.label-option')).every(row => {
          const pill = row.querySelector('.label-pill').getBoundingClientRect();
          const check = row.querySelector('.menu-option-check').getBoundingClientRect();
          return Math.abs(pill.left - title.left) < 1 && pill.right + 7 <= check.left &&
            row.getBoundingClientRect().height >= 44 && check.right <= innerWidth;
        });
      })()`,
    );
    await search(page, 'Label 39');
    await pick(page, 'Label 39', 'option');
    await expect.poll(() => mutation(page)).toEqual({ action: 'add', name: 'Label 39' });
    await expect(sheet(page)).toHaveCount(1);
    await fits(page, 'document.documentElement.scrollWidth <= innerWidth');
    await button(page, 'Close edit labels').click();
    await hidden(page);
  });
});

test('desktop choice menus retain popovers without a sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 740 });
  await button(page, ASSIGNEE).click();
  await expect(page.locator('.run-actions-popover')).toBeAttached();
  await expect(sheet(page)).toHaveCount(0);
  await search(page, 'Person 39');
  await pick(page, 'Person 39');
  await expect.poll(() => mutation(page)).toEqual({ accountId: 'person-39' });
  await expect(button(page, PICKED)).toBeFocused();
});
