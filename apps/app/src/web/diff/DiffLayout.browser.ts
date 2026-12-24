// These check the diff's geometry, native scrolling and the tree's computed styles.
import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

type Bounds = { bottom: number; lastBottom: number; top: number; lastTop: number };

type Tree = {
  expanded: string | null;
  icon: string;
  marker: string | null;
  ellipsis: boolean;
};

const LAST_FILE = '[aria-label="Expand src/file-11.spec.ts"]';

const preview = (page: Page) => page.locator('.diff-preview');

const previewTop = (page: Page) => preview(page).evaluate((element) => element.scrollTop);

test.beforeEach(async ({ openFixture }) => {
  await openFixture(new URL('./DiffLayout.fixture.tsx', import.meta.url));
});

test.describe('at 1280px', () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test('the final collapsed file stays fully visible in a short list and reachable in a narrow view', async ({
    page,
  }) => {
    const bounds = (): Promise<Bounds> =>
      page.evaluate(`(() => {
        const viewport = document.querySelector('.diff-preview').getBoundingClientRect();
        const last = document.querySelector('${LAST_FILE}').getBoundingClientRect();
        return { bottom: viewport.bottom, lastBottom: last.bottom, top: viewport.top, lastTop: last.top };
      })()`);

    await expect(page.locator(LAST_FILE)).toBeAttached();

    const desktop = await bounds();

    expect(desktop.lastBottom).toBeLessThanOrEqual(desktop.bottom);
    expect(desktop.lastTop).toBeGreaterThanOrEqual(desktop.top);

    await page.setViewportSize({ width: 390, height: 500 });
    await preview(page).evaluate((element) => {
      element.scrollTop = 100_000;
    });
    await expect
      .poll(async () => {
        const value = await bounds();

        return value.lastBottom <= value.bottom && value.lastTop >= value.top;
      })
      .toBe(true);
  });
});

test.describe('at 1280 by 900', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the next-file key goes on from the file it picked, however short the last files are', async ({
    page,
  }) => {
    await page.locator('.diff-review-preview').focus();

    for (let index = 1; index < 12; index += 1) {
      await page.keyboard.press('}');
      await expect(
        page.locator(`[data-item-path="src/file-${index}.spec.ts"][aria-selected="true"]`),
      ).toBeAttached();
    }

    await expect(page.locator('[aria-label="Collapse src/file-11.spec.ts"]')).toBeAttached();
  });
});

test.describe('at 1280 by 800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the changed files tree shows directory icons and cuts names with a plain ellipsis', async ({
    page,
  }) => {
    const tree = (): Promise<Tree | undefined> =>
      page.evaluate(() => {
        const root = document.querySelector('.diff-file-tree-pane file-tree-container')?.shadowRoot;

        const directory = root?.querySelector('[data-item-path="src/"]');
        const icon = directory?.querySelector('[data-item-section="icon"]');

        if (!root || !directory || !icon) return undefined;

        const marker = root.querySelector('[data-truncate-marker]');
        const name = root.querySelector('[data-truncate-container]');
        const style = name && getComputedStyle(name);

        return {
          expanded: directory.getAttribute('aria-expanded'),
          icon: getComputedStyle(icon, '::after').maskImage,
          marker: marker && getComputedStyle(marker).display,
          ellipsis: style?.overflow === 'hidden' && style.textOverflow === 'ellipsis',
        };
      });

    await expect.poll(tree).not.toBeUndefined();

    const shown = await tree();

    expect(shown?.expanded).toBe('true');
    expect(shown?.icon).toContain('svg');
    expect(shown?.marker).toBeNull();
    expect(shown?.ellipsis).toBe(true);
  });
});

test.describe('at 980px', () => {
  test.use({ viewport: { width: 980, height: 1256 } });

  test('diff scroll keys work from its toolbar and preview while leaving other panes alone', async ({
    page,
  }) => {
    await expect(preview(page)).toBeAttached();
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<aside data-vim-pane><button id="other-pane">Other pane</button></aside>',
      );

      const diff = document.querySelector<HTMLElement>('.diff-preview');

      if (diff) {
        diff.style.height = '100px';
        diff.style.flex = 'none';
        diff.scrollTop = 0;
      }

      document.querySelector<HTMLElement>('#other-pane')?.focus({ preventScroll: true });

      // Added after the Vim engine's capture listener, so it hears each key once the engine has.
      const handledKeys: string[] = [];

      Object.assign(window, { handledKeys });
      window.addEventListener('keydown', (event) => handledKeys.push(event.key), true);
    });
    await expect
      .poll(() => preview(page).evaluate((element) => element.scrollHeight > element.clientHeight))
      .toBe(true);
    await page.keyboard.press('j');
    await expect.poll(() => page.evaluate('window.handledKeys.includes("j")')).toBe(true);
    expect(await previewTop(page)).toBe(0);

    const sideBySide = page.locator('button').filter({ hasText: /^Side by side$/ });

    await sideBySide.click();
    await sideBySide.evaluate((button: HTMLElement) => button.focus({ preventScroll: true }));
    await page.keyboard.press('j');
    await expect.poll(() => previewTop(page)).toBe(48);
    await page.locator('.diff-review-preview').evaluate((pane: HTMLElement) => {
      pane.tabIndex = 0;
      pane.focus({ preventScroll: true });
    });
    await page.keyboard.press('j');
    await expect.poll(() => previewTop(page)).toBe(96);
  });
});

test.describe('at 980 by 300', () => {
  test.use({ viewport: { width: 980, height: 300 } });

  test('the Mac app moves a diff it hosts by its own Vim keys', async ({ page }) => {
    await expect(preview(page)).toBeAttached();
    await page.evaluate("window.scrollHosted({ motion: 'down', count: 3 })");
    await expect.poll(() => previewTop(page)).toBe(144);
    await page.evaluate("window.scrollHosted({ motion: 'first', count: 1 })");
    await expect.poll(() => previewTop(page)).toBe(0);
  });
});
