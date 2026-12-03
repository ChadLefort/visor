// Stays in Chrome: it proves Chrome's own KeyboardEvent reports AltGraph, which happy-dom's doesn't.
import { expect, test } from '@visor/testing/browser/browser.fixture';

test('reads an AltGr key press from a real KeyboardEvent', async ({ page, openFixture }) => {
  await openFixture(new URL('./keymap.fixture.ts', import.meta.url), { styles: false });
  await expect(page.locator('body[data-ready=true]')).toBeAttached();

  // AltGr+Q types @ on a German layout. DevTools can't hold AltGraph, so the page makes the event.
  const read = await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '@',
        code: 'KeyQ',
        ctrlKey: true,
        altKey: true,
        modifierAltGraph: true,
      }),
    );

    return JSON.parse(document.querySelector('output:last-of-type')?.textContent ?? 'null');
  });

  expect(read).toEqual({
    chord: { mod: false, ctrl: false, alt: false, shift: false, key: '@' },
    matches: true,
  });
});
