// In a real browser: CodeMirror applies completions as snippets, with tab stops for a trusted Tab.
import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Completions ignore accepting for a moment after they open, so the page's clock runs that out.
const COMPLETION_SETTLES_MS = 100;

const openCompletions = async (
  page: Page,
  openFixture: (entry: URL, options: { search: string; styles: boolean }) => Promise<void>,
  language: string,
) => {
  await page.clock.install();
  await openFixture(new URL('./completion.browser.fixture.ts', import.meta.url), {
    search: `?language=${language}`,
    styles: false,
  });
  await expect.poll(() => page.evaluate('!!window.completionFixture')).toBe(true);
  await page.evaluate('window.completionFixture.start()');
  await expect.poll(() => page.evaluate('window.completionFixture.options().length')).toBe(4);
  await page.clock.runFor(COMPLETION_SETTLES_MS);
};

for (const language of ['css', 'html'])
  test(`${language} negotiates completions and inserts snippets with working tab stops`, async ({
    page,
    openFixture,
  }) => {
    await openCompletions(page, openFixture, language);
    expect(await page.evaluate('window.completionFixture.details()')).toContain(
      language === 'css' ? 'Already included documentation' : 'Resolved documentation',
    );
    await page.evaluate(
      `window.completionFixture.accept('${language === 'css' ? 'color' : 'div'}')`,
    );
    expect(await page.evaluate('window.completionFixture.snapshot()')).toEqual({
      text: language === 'css' ? 'color: red;' : '<div></div>',
      selected: language === 'css' ? 'red' : 'div',
      insertMode: true,
    });

    if (language === 'html') {
      await page.keyboard.insertText('span');
      expect(await page.evaluate('window.completionFixture.snapshot().text')).toBe('<span></span>');
    }

    await page.keyboard.press('Tab');
    expect(await page.evaluate('window.completionFixture.cursor()')).toBe(
      language === 'css' ? 11 : 6,
    );
    expect(await page.evaluate('window.completionFixture.snapshot().selected')).toBe('');
    expect(
      await page.evaluate(
        'window.completionFixture.messages.some(({method}) => method === "completionItem/resolve")',
      ),
    ).toBe(language === 'html');
  });

for (const [label, expected] of [
  ['literal', '$1'],
  ['defaults', 'default'],
  ['escaped', '${name} $1 } \\ #{literal}'],
])
  test(`completion ${label} preserves plain text and honors negotiated defaults`, async ({
    page,
    openFixture,
  }) => {
    await openCompletions(page, openFixture, 'typescript');
    await page.evaluate(`window.completionFixture.accept('${label}')`);
    expect(await page.evaluate('window.completionFixture.snapshot().text')).toBe(expected);
  });
