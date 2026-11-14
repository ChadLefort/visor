import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  type OpenFixture,
  sheetSettled,
  test,
} from '@visor/testing/browser.fixture';
import * as z from 'zod/mini';

const PathsSchema = z.object({ paths: z.array(z.string()) });

const tokenColor = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('span');

    probe.style.color = `var(${name})`;
    document.body.append(probe);

    const color = getComputedStyle(probe).color;

    probe.remove();

    return color;
  }, token);

// Folders under home to suggest, ~/scan-me holding one repository; ~/notes is no repository.
const open = async (page: Page, openFixture: OpenFixture, phone: boolean) => {
  const added: string[][] = [];

  await fakeBackend(page, async (request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/folders')
      return Response.json([
        { path: '/home/owner/notes', label: '~/notes' },
        { path: '/home/owner/scan-me', label: '~/scan-me' },
      ]);

    if (url.pathname === '/api/projects/repositories')
      return Response.json(
        url.searchParams.get('folder') === '/home/owner/scan-me'
          ? [{ path: '/home/owner/scan-me/api', name: 'api' }]
          : [],
      );

    if (url.pathname === '/api/projects' && request.method === 'POST') {
      const { paths } = PathsSchema.parse(await request.json());

      if (paths.includes('/home/owner/notes'))
        return Response.json(
          { error: "/home/owner/notes isn't a Git repository.", code: 'invalid-request' },
          { status: 400 },
        );

      added.push(paths);

      return Response.json({ ok: true });
    }

    return undefined;
  });
  await openFixture(new URL('./AddProject.fixture.tsx', import.meta.url));
  await page.getByRole('button', { name: 'Add a project' }).click();

  if (phone) await sheetSettled(page);

  return added;
};

for (const [width, phone] of [
  [1280, false],
  [390, true],
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: phone });

    test('a folder suggestion picked by click scans it in place, and its repository adds', async ({
      page,
      openFixture,
    }) => {
      const added = await open(page, openFixture, phone);

      await page.getByRole('button', { name: /Add repositories from a folder/ }).click();
      await page.getByRole('menuitem', { name: '~/scan-me' }).click();

      await expect(page.getByRole('checkbox', { name: /api/ })).toBeChecked();
      await page.getByRole('button', { name: 'Add 1 project' }).click();
      await expect.poll(() => added).toEqual([['/home/owner/scan-me/api']]);
    });

    test('a folder suggestion picked with the arrow keys and Enter scans it in place', async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, phone);
      await page.getByRole('button', { name: /Add repositories from a folder/ }).click();

      const field = page.getByRole('searchbox', { name: 'Folder to look in' });

      await expect(page.getByRole('menuitem')).toHaveText(['~/notes', '~/scan-me']);
      await field.focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');

      await expect(page.getByText('Repositories in /home/owner/scan-me')).toBeVisible();
      await expect(page.getByRole('checkbox', { name: /api/ })).toBeChecked();
    });

    test('a suggested folder that is no repository says so and keeps the dialog open', async ({
      page,
      openFixture,
    }) => {
      const added = await open(page, openFixture, phone);

      await page.getByRole('button', { name: /Choose a repository/ }).click();
      await page.getByRole('menuitem', { name: '~/notes' }).click();

      const alert = page.getByRole('alert');

      await expect(alert).toContainText("isn't a Git repository");
      // Errors read in the danger color, not a note's muted one.
      await expect(alert).toHaveCSS('color', await tokenColor(page, '--danger'));
      await expect(page.getByRole('searchbox', { name: 'Repository folder' })).toHaveValue(
        '~/notes',
      );
      expect(added).toEqual([]);
    });
  });
