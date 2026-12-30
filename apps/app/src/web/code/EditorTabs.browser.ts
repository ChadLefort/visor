import type { Page } from '@playwright/test';
import { codeBackend, TAB_TEXTS } from '@visor/editor/testing/file-editor/code-backend.fixture.ts';
import {
  expect,
  fakeBackend,
  test as base,
  typeSequence,
} from '@visor/testing/browser/browser.fixture';

const test = base.extend<{ gone: Set<string> }>({
  gone: [
    async ({ page, openFixture }, use) => {
      const { handleRequest, gone } = codeBackend(TAB_TEXTS);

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
