import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  test as base,
  typeSequence,
} from '@visor/testing/browser/browser.fixture';

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/7yMK/gAAAABJRU5ErkJggg==';

const TEXTS: Record<string, string> = {
  'src/a.ts': 'const a = 1;\n',
  'src/b.ts': 'const b = 2;\n',
  'src/crlf.ts': 'const c = 3;\r\nconst d = 4;\r\n',
  'README.md':
    '# Hello\n\nSome **bold** words and [a link](src/b.ts).\n\n![photo](/etc/photo.png)\n',
  'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>\n',
};

const tabsBackend = () => {
  const gone = new Set<string>();

  const handleRequest = (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/code/file') {
      const path = url.searchParams.get('path') ?? '';

      if (gone.has(path)) {
        return Response.json(
          {
            error: 'That file is not in this directory, or Git ignores it.',
            code: 'invalid-request',
          },
          { status: 400 },
        );
      }

      return Response.json({ path, size: 1, text: TEXTS[path] ?? '', revision: `r-${path}` });
    }

    if (url.pathname === '/api/code/tree') {
      return Response.json({
        files: [...Object.keys(TEXTS), 'logo.png']
          .filter((path) => !gone.has(path))
          .map((path) => ({ path })),
        truncated: false,
      });
    }

    if (url.pathname === '/api/code/image') {
      return new Response(Buffer.from(PIXEL, 'base64'), {
        headers: { 'content-type': 'image/png' },
      });
    }

    return undefined;
  };

  return { handleRequest, gone };
};

const test = base.extend<{ gone: Set<string> }>({
  gone: [
    async ({ page, openFixture }, use) => {
      const { handleRequest, gone } = tabsBackend();

      await fakeBackend(page, handleRequest);
      await openFixture(new URL('./EditorTabs.fixture.tsx', import.meta.url));
      await expect(page.locator('.cm-content')).toBeAttached();
      await use(gone);
    },
    { auto: true },
  ],
});

const tabs = (page: Page) =>
  expect.poll(() =>
    page
      .locator('.code-tabs li .code-tab-name')
      .evaluateAll((names) => names.map((name) => name.getAttribute('title'))),
  );

const showing = async (page: Page, path: string) => {
  const content = page.locator(`[aria-label="Editing ${path}"] .cm-content`);

  await content.focus();
  await expect(content).toBeFocused();
};

const edit = async (page: Page, path: string, typed: string) => {
  await page.evaluate(`window.showFile(${JSON.stringify(path)})`);
  await showing(page, path);
  await page.keyboard.type(`O${typed}`);
  await page.keyboard.press('Escape');
};

test('Space b u and the key reopen tabs, passing over a file that’s gone', async ({
  page,
  gone,
}) => {
  await edit(page, 'src/b.ts', '');
  await page.keyboard.press('u');
  await page.evaluate(`window.showFile('README.md')`);
  await showing(page, 'README.md');

  await typeSequence(page, ' bd');
  await tabs(page).toEqual(['src/a.ts', 'src/b.ts']);
  await typeSequence(page, ' bd');
  await tabs(page).toEqual(['src/a.ts']);

  await typeSequence(page, ' bu');
  await tabs(page).toEqual(['src/a.ts', 'src/b.ts']);
  await showing(page, 'src/b.ts');

  await typeSequence(page, ' bd');
  await tabs(page).toEqual(['src/a.ts']);
  gone.add('src/b.ts');

  await page.keyboard.press('Control+Shift+T');
  await tabs(page).toEqual(['src/a.ts', 'README.md']);
});

test('Space f r lists what was opened here, most recent first', async ({ page }) => {
  await edit(page, 'src/b.ts', '');
  await page.keyboard.press('u');
  await typeSequence(page, ' fr');

  const rows = page.locator('.finder [role="option"]');

  await expect(rows.locator('.finder-name')).toHaveText(['b.ts', 'a.ts']);

  await rows.nth(1).dblclick();
  await showing(page, 'src/a.ts');
});

test('Space c p previews Markdown over the editor, which keeps its edits', async ({ page }) => {
  await edit(page, 'README.md', 'zz');

  const preview = page.locator('.file-editor-preview');

  await expect(preview).toHaveCount(0);
  await typeSequence(page, ' cp');
  await expect(preview.locator('strong')).toHaveText('bold');
  await expect(preview).toContainText('zz');
  // A see-through window look shows what's under the preview, so the file there is hidden.
  await expect(page.locator('.file-editor-surface')).toHaveCSS('visibility', 'hidden');
  await expect(preview.locator('img')).toHaveCount(0);

  await preview.locator('a').click();
  await showing(page, 'src/b.ts');
  await page.evaluate(`window.showFile('README.md')`);
  await showing(page, 'README.md');
  await expect(page.locator('.cm-line').first()).toHaveText('zz');
});

test('hosted, the app lists the open files and picks, switches and closes them', async ({
  page,
}) => {
  await page.goto(`${page.url()}?phone`);
  await showing(page, 'src/a.ts');
  await page.evaluate(`window.showFile('src/b.ts')`);
  await showing(page, 'src/b.ts');
  await expect(page.locator('.code-tabs')).toHaveCount(0);

  const lastReport = () =>
    page.evaluate(() =>
      (window as unknown as { toPhone: { type: string }[] }).toPhone
        .filter(({ type }) => type === 'tabs')
        .at(-1),
    );

  const tabsAre = (paths: string[], active: string) =>
    expect.poll(lastReport).toEqual({
      type: 'tabs',
      folder: '/repo',
      tabs: paths.map((path) => ({ path, name: path.split('/').at(-1) })),
      active,
    });

  const ask = (method: string, path: string) =>
    page.evaluate(
      ([name, input]) =>
        (
          window as unknown as {
            phoneTabMethods: Record<string, (input: unknown) => void>;
          }
        ).phoneTabMethods[name]?.({ path: input }),
      [method, path],
    );

  await tabsAre(['src/a.ts', 'src/b.ts'], 'src/b.ts');

  await ask('openTab', 'src/a.ts');
  await showing(page, 'src/a.ts');
  await tabsAre(['src/a.ts', 'src/b.ts'], 'src/a.ts');

  await edit(page, 'src/b.ts', 'zz');
  await ask('openTab', 'src/a.ts');
  await ask('closeTab', 'src/b.ts');
  await expect(page.getByText("src/b.ts has changes you haven't saved.")).toBeVisible();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await tabsAre(['src/a.ts'], 'src/a.ts');

  await page.evaluate(`window.showFile('README.md')`);
  await showing(page, 'README.md');
  await ask('closeOtherTabs', 'README.md');
  await tabsAre(['README.md'], 'README.md');
});

test('hosted, a tab that moved to another pane leaves its file clean and shows the other one', async ({
  page,
}) => {
  await page.goto(`${page.url()}?phone`);
  await showing(page, 'src/a.ts');
  await edit(page, 'src/b.ts', 'zz');

  await page.evaluate(async () => {
    const { phoneTabMethods } = window as unknown as {
      phoneTabMethods: {
        readEdits: (input: unknown) => Promise<{ text: string }>;
        leaveTab: (input: unknown) => Promise<void>;
      };
    };

    const { text } = await phoneTabMethods.readEdits({ path: 'src/b.ts' });

    await phoneTabMethods.leaveTab({ path: 'src/b.ts', text });
  });
  await showing(page, 'src/a.ts');

  await page.evaluate(`window.showFile('src/b.ts')`);
  await showing(page, 'src/b.ts');
  await expect(page.locator('.cm-content')).not.toContainText('zz');
  await expect(page.getByText('Unsaved')).toHaveCount(0);
});
