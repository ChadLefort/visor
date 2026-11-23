import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';

type Told = { type: string; [key: string]: unknown };

const told = (page: Page, type: string) =>
  page.evaluate(
    (kind) =>
      (window as unknown as { told: Told[] }).told.filter((message) => message.type === kind),
    type,
  );

test.use({ viewport: { width: 390, height: 844 } });

test("a changed file tells the app its side and hunks, and the app's side switch shows the other", async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./PhoneGit.fixture.tsx', import.meta.url));
  await expect.poll(() => told(page, 'ready')).toHaveLength(1);
  await expect
    .poll(() => told(page, 'gitFile'))
    .toEqual([{ type: 'gitFile', path: 'index.html', side: 'unstaged', hunks: 1 }]);
  await page.evaluate(() =>
    (window as unknown as { visorPhone: { side: (side: string) => void } }).visorPhone.side(
      'staged',
    ),
  );
  await expect.poll(async () => (await told(page, 'gitFile')).at(-1)?.side).toBe('staged');
});

test('a commit tells the app its files, and the one the app picks becomes the one it shows', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./PhoneGit.fixture.tsx', import.meta.url), { search: '?page=commit' });
  await expect
    .poll(async () => (await told(page, 'commit')).at(-1)?.files)
    .toEqual([
      { path: 'src/account/saved-carts.ts', change: 'added', added: 1, removed: 0 },
      { path: 'src/carts/cart-cache.ts', change: 'added', added: 1, removed: 0 },
    ]);
  await page.evaluate(() =>
    (
      window as unknown as { visorPhone: { showFile: (input: unknown) => void } }
    ).visorPhone.showFile({
      path: 'src/carts/cart-cache.ts',
    }),
  );
  await expect
    .poll(async () => (await told(page, 'commit')).at(-1)?.active)
    .toBe('src/carts/cart-cache.ts');
});
