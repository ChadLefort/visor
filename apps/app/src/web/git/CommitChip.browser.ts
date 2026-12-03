import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { gitBackend } from './git-backend.fixture';

test("a reply's commit ids that name a commit open it in the Git window, asked about in one request", async ({
  page,
  openFixture,
}) => {
  const backend = gitBackend();

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./CommitChip.fixture.tsx', import.meta.url));

  const chips = page.getByRole('button', { name: /^Commit 81458c8, TEST-431: Greet/ });

  await expect(chips).toHaveCount(2);
  await expect(page.getByText('abcdef0123', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /abcdef0123/ })).toHaveCount(0);
  expect(
    backend.requests.filter(({ path }) => path === '/api/git/resolve').map(({ body }) => body),
  ).toEqual([{ hashes: ['81458c8', 'abcdef0123'] }]);

  await chips.first().click();
  await expect(
    page.getByRole('dialog').getByRole('region', { name: /^Commit 81458c8/ }),
  ).toBeVisible();
});
