// In a real browser: stepping through the files shown, and what a swipe over them would scroll.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

const DIRECTORY = '/repo/chambers';
const FILES = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
const LINES = Array.from({ length: 200 }, (_, line) => `const line${line + 1} = 1;`).join('\n');
const WIDE = `const wide = '${'x'.repeat(2000)}';\n${LINES}`;

const backend = async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  if (pathname === '/api/code/folders') {
    return Response.json([
      { path: DIRECTORY, name: 'chambers', detail: 'Project', terminal: 'code-0123456789abcdef' },
    ]);
  }

  if (pathname === '/api/code/tree') {
    return Response.json({ files: FILES.map((path) => ({ path })), truncated: false });
  }

  if (pathname === '/api/code/file') {
    const path = searchParams.get('path') ?? '';

    return Response.json({ path, size: WIDE.length, text: WIDE, revision: 'r1' });
  }

  return undefined;
};

const shows = (page: Page, path: string) =>
  expect(page.getByRole('region', { name: `Editing ${path}` })).toBeAttached();

const step = (page: Page, direction: 'back' | 'forward') =>
  page.evaluate(`window.runCommand('file-${direction}')`);

const open = async (page: Page, path: string) => {
  await page.getByRole('treeitem', { name: path.replace('src/', '') }).click();
  await shows(page, path);
};

test.beforeEach(async ({ page, openFixture }) => {
  await fakeBackend(page, backend);
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url), {
    search: '?file=src/a.ts',
  });
  await shows(page, 'src/a.ts');
});

test('files step back and forward at the place they were left, and stop at either end', async ({
  page,
}) => {
  expect(await step(page, 'back')).toBe(false);

  await page.locator('.cm-scroller').evaluate((element) => element.scrollTo({ top: 900 }));
  await open(page, 'src/b.ts');
  await open(page, 'src/c.ts');

  expect(await step(page, 'forward')).toBe(false);
  expect(await step(page, 'back')).toBe(true);
  await shows(page, 'src/b.ts');
  expect(await step(page, 'back')).toBe(true);
  await shows(page, 'src/a.ts');
  await expect
    .poll(() => page.locator('.cm-scroller').evaluate((element) => element.scrollTop))
    .toBe(900);
  await expect.poll(() => step(page, 'back')).toBe(false);

  expect(await step(page, 'forward')).toBe(true);
  await shows(page, 'src/b.ts');
  expect(await step(page, 'forward')).toBe(true);
  await shows(page, 'src/c.ts');
  await expect.poll(() => step(page, 'forward')).toBe(false);
});

test('a long line scrolls sideways until its edge, and a wrapped one never does', async ({
  page,
}) => {
  const scroller = page.locator('.cm-scroller');
  const box = await scroller.boundingBox();
  const at = { x: (box?.x ?? 0) + 200, y: (box?.y ?? 0) + 60 };

  const scrolls = (towards: 'start' | 'end') =>
    page.evaluate(`window.scrollsSideways(${JSON.stringify({ ...at, towards })})`);

  expect(await scrolls('start')).toBe(false);
  expect(await scrolls('end')).toBe(true);

  await scroller.evaluate((element) => element.scrollTo({ left: 300 }));
  expect(await scrolls('start')).toBe(true);

  await scroller.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
  await expect.poll(() => scrolls('end')).toBe(false);

  await scroller.evaluate((element) => element.scrollTo({ left: 0 }));
  await page.evaluate("window.runCommand('toggle-word-wrap')");
  await expect(page.locator('.cm-lineWrapping')).toBeAttached();
  await expect.poll(() => scrolls('end')).toBe(false);
});
