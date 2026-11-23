import type { Page } from '@playwright/test';
import { GIT_ROUTES } from '@visor/shared/git';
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

// Where the first diff line is drawn, from the top of the screen, once Pierre drew one.
const firstLineTop = (page: Page) =>
  page.evaluate(`(() => {
  const line = [...document.querySelectorAll('diffs-container')]
    .flatMap((host) => [...host.shadowRoot.querySelectorAll('[data-line]')])[0];
  return line ? line.getBoundingClientRect().top : null;
})()`);

const paragraph =
  'Stop scoping the saved carts to the first account, since the account page now lists every cart and saves them together with the rest.';

test("a commit's long message waits behind one line, so the diff starts near the top", async ({
  page,
  openFixture,
}) => {
  const git = gitBackend();

  await fakeBackend(page, async (request) => {
    const answer = await git.handle(request);

    if (new URL(request.url).pathname !== GIT_ROUTES.commit.path || !answer) return answer;

    const commit = (await answer.json()) as Record<string, unknown>;

    return Response.json({ ...commit, body: [paragraph, paragraph, paragraph].join('\n\n') });
  });
  await openFixture(new URL('./PhoneGit.fixture.tsx', import.meta.url), { search: '?page=commit' });
  await expect(page.getByRole('button', { name: /Merge pull request #124/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect.poll(() => firstLineTop(page)).not.toBeNull();
  expect(await firstLineTop(page)).toBeLessThan(844 * 0.25);
  await expect(page.getByRole('button', { name: /Show file tree|Hide file tree/ })).toHaveCount(0);

  await page.getByRole('button', { name: /Merge pull request #124/ }).click();
  await expect(page.getByText(paragraph).first()).toBeVisible();
});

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
  // The app's own bar picks the side and stages the file.
  await expect(page.getByRole('radiogroup', { name: 'Side' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Stage file|Unstage file/ })).toHaveCount(0);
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
