import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capture, captureDialog, expect, inEachTheme, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

const openFile = async (page: Page, repository: string) => {
  await visit(
    page,
    `/code?${new URLSearchParams({ folder: repository, file: 'src/chambers.ts' })}`,
  );
  await expect(page.getByRole('textbox', { name: 'Contents of src/chambers.ts' })).toContainText(
    'chamberStatus',
  );
};

inEachTheme((shot) => {
  test('the Code view', async ({ page, demo }) => {
    await openFile(page, demo.repository);
    await capture(page, shot('code.png'));
  });
});

test("the Code view's file finder", async ({ page, demo }) => {
  await openFile(page, demo.repository);
  await page.getByRole('button', { name: /^Find file/ }).click();

  const finder = page.getByRole('dialog');

  await finder.getByRole('textbox').fill('cart-cache');
  await expect(finder.getByRole('option')).toHaveCount(1);
  await captureDialog(page, 'one-dark-code-finder.png');
});
