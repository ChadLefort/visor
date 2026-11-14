// In a real browser: diagnostics land in two CodeMirror views through the language server extension.
import { expect, test } from '@visor/testing/browser.fixture';

test('an unsaved dependency edit refreshes diagnostics in the importing pane', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./session.browser.fixture.ts', import.meta.url), { styles: false });
  await expect
    .poll(() =>
      page.evaluate(
        'window.lspFixture?.messages.filter(({method}) => method === "textDocument/diagnostic").length ?? 0',
      ),
    )
    .toBeGreaterThanOrEqual(2);
  expect(await page.evaluate('window.lspFixture.diagnostics()')).toEqual([[], []]);
  await page.evaluate('window.lspFixture.edit(\'export const value = "text";\')');
  await expect
    .poll(() => page.evaluate('window.lspFixture.diagnostics()[1]'))
    .toEqual(['toFixed is not available on a string']);
  await page.evaluate('window.lspFixture.edit("export const value = 1;")');
  await expect.poll(() => page.evaluate('window.lspFixture.diagnostics()[1]')).toEqual([]);
});
