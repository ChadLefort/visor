import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { answerInstances } from './instances-data.fixture';

// What fits, what a tap lands on and where the popover and dialog sit need a browser;
// InstancePicker.test.tsx and MoveRunDialog.test.tsx cover what they offer and send.

const open = async (page: Page, openFixture: OpenFixture, search: string) => {
  await fakeBackend(page, async (request) => {
    if (new URL(request.url).pathname.endsWith('/move')) {
      return Response.json({ error: 'GLaDOS is busy with another move.' }, { status: 409 });
    }

    return answerInstances(request) ?? Response.json({ error: 'Not here.' }, { status: 404 });
  });
  await openFixture(new URL('./Orchestrator.fixture.tsx', import.meta.url), { search });
};

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const heights = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((items) =>
      items
        .filter((item) => item.checkVisibility())
        .map((item) => item.getBoundingClientRect().height),
    );

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: width < 760 });

    test(`a line picks a linked instance that can take it at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, '?linked');

      const pickers = page.getByRole('button', { name: /Instance/ });

      await expect(pickers).toHaveCount(3);
      await pickers.first().click();

      if (width < 760) await sheetSettled(page);

      const options = page.getByRole('option');

      await expect(options).toHaveText([
        'This instance',
        'SStudioHas the repository',
        'TTowerWill clone it',
        "GGLaDOSDoesn't answer",
      ]);
      await expect(options.nth(3)).toHaveAttribute('aria-disabled', 'true');
      expect(await noSidewaysScroll(page)).toBe(true);

      if (width < 760) {
        expect(Math.min(...(await heights(page, '[role=option]')))).toBeGreaterThanOrEqual(44);
      }

      await options.nth(1).click();
      await expect(page.getByText('Studio uses its own workflow for this project.')).toBeVisible();
      expect(await noSidewaysScroll(page)).toBe(true);
    });

    test(`a run moves to another instance from its menu, and a refusal stays in the dialog at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, '?linked&more');
      await page.getByRole('button', { name: 'More for Write the notes' }).click();

      if (width < 760) await sheetSettled(page);

      await page.getByRole('menuitem', { name: 'Move to another instance' }).click();

      const dialog = page.getByRole('alertdialog');

      await expect(dialog.getByRole('radio')).toHaveCount(3);
      expect(await noSidewaysScroll(page)).toBe(true);

      if (width < 760) {
        expect(
          Math.min(
            ...(await heights(page, '[role=alertdialog] .radio-row, [role=alertdialog] button')),
          ),
        ).toBeGreaterThanOrEqual(44);
      }

      await dialog.locator('.radio-row', { hasText: 'Studio' }).click();
      await dialog.getByRole('button', { name: 'Move' }).click();
      await expect(dialog.getByRole('alert')).toContainText('GLaDOS is busy with another move.');
    });
  });
}
