import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

// `{` and `}` are Shift and a bracket key, as typed.
const KEYS: Record<string, string> = {
  '{': 'Shift+BracketLeft',
  '}': 'Shift+BracketRight',
  G: 'Shift+G',
};

const press = (page: Page, key: string) => page.keyboard.press(KEYS[key] ?? key);

const pressEach = async (page: Page, keys: string) => {
  for (const key of keys) await press(page, key);
};

const timeline = (page: Page) => page.locator('.timeline');

const timelineTop = (page: Page) => timeline(page).evaluate((element) => element.scrollTop);

const focus = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));

const focusedText = (page: Page, text: string) => expect(page.locator(':focus')).toHaveText(text);

const focusedLabel = (page: Page, label: string) =>
  expect(page.locator(':focus')).toHaveAttribute('aria-label', label);

const toggle = (page: Page, name: string) =>
  expect(page.locator('.progress-toggle:focus-within')).toHaveText(new RegExp(`^${name}`));

const mode = (page: Page, value: string) =>
  expect(page.locator('.composer')).toHaveAttribute('data-vim', value);

// Each press of `key` lands on the next of `expected`.
const steps = async (page: Page, key: string, expected: readonly string[]) => {
  for (const label of expected) {
    await press(page, key);
    await focusedLabel(page, label);
  }
};

/**
 * Scrolls the transcript up with the wheel, as a reader does, which stops it following new
 * messages, and returns where it rests.
 */
const readEarlier = async (page: Page) => {
  const start = await timelineTop(page);

  await timeline(page).hover();
  await page.mouse.wheel(0, -400);
  await expect.poll(() => timelineTop(page)).toBe(start - 400);

  return start - 400;
};

const host = '[aria-label="Workspace runtime: Host"]';

const frame = (page: Page) =>
  page.evaluate(() => {
    const selectors = [
      '.app-shell',
      '.workspace-main',
      '#main-content',
      '.active-run',
      '.run-workspace',
      '.conversation-panel',
    ];

    return {
      window: scrollY,
      ancestors: selectors.map((selector) => document.querySelector(selector)?.scrollTop),
      composerBottom: document.querySelector('.composer')?.getBoundingClientRect().bottom,
      conversationBottom: document.querySelector('.conversation-panel')?.getBoundingClientRect()
        .bottom,
    };
  });

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  search = '',
) => {
  await openFixture(new URL('./PaneScroll.fixture.tsx', import.meta.url), { search });
  await mode(page, 'insert');
  await expect(page.locator('.composer .cm-content')).toBeAttached();
  await expect.poll(() => timelineTop(page)).toBeGreaterThan(100);
};

test.use({ viewport: { width: 1288, height: 704 } });

test.describe('the transcript', () => {
  test.beforeEach(async ({ page, openFixture }) => open(page, openFixture));

  test('pane jumps and blocked pane jumps leave the chat frame and composer in place', async ({
    page,
  }) => {
    await page.locator('#details-toggle').click();
    await expect(page.locator('.run-workspace')).toHaveAttribute('data-details', 'hidden');
    await focus(page, '.timeline');

    const before = await frame(page);

    // Observe unclaimed keys after the capture handler, including a pane edge with no destination.
    await page.evaluate(() => {
      const unclaimed: string[] = [];

      Object.assign(window, { unclaimedPaneKeys: unclaimed });
      window.addEventListener('keydown', (event) => {
        if (event.ctrlKey && 'hjkl'.includes(event.key) && !event.defaultPrevented)
          unclaimed.push(event.key);
      });
    });
    await page.keyboard.press('Control+j');
    await mode(page, 'normal');
    await page.keyboard.press('Control+l');
    expect(await page.evaluate('window.unclaimedPaneKeys')).toEqual([]);
    expect(await frame(page)).toEqual(before);

    for (const key of ['k', 'k', 'k', 'h', 'j', 'k', 'l', 'j', 'j']) {
      await page.keyboard.press(`Control+${key}`);
      expect(await frame(page)).toEqual(before);
    }
  });

  test('details motions stay in details, including the Runtime Host picker and pane ends', async ({
    page,
  }) => {
    const held = await readEarlier(page);

    await focus(page, host);
    await press(page, 'j');
    await focusedText(page, 'Session');
    expect(await timelineTop(page)).toBe(held);
    await press(page, 'k');
    await focusedText(page, 'Host');
    await press(page, '}');
    await focusedText(page, 'Session');
    await press(page, '{');
    await focusedText(page, 'Chat details');
    await press(page, 'G');
    await focusedText(page, 'Session');
    await press(page, 'j');
    await focusedText(page, 'Session');
    await typeSequence(page, 'gg');
    await focusedText(page, 'Chat details');
    await press(page, 'k');
    await focusedText(page, 'Chat details');
    expect(await timelineTop(page)).toBe(held);
  });

  test('scroll sequences reset on leaving the transcript and custom bindings stay pane-local', async ({
    page,
  }) => {
    const held = await readEarlier(page);

    await focus(page, '.timeline');
    await press(page, 'g');
    await focus(page, host);
    await focus(page, '.timeline');
    await press(page, 'g');
    expect(await timelineTop(page)).toBe(held);
    await press(page, 'g');
    await expect.poll(() => timelineTop(page)).toBe(0);

    await page.evaluate('window.setKeybindings({ "scroll.line-down": ["n"] })');
    await press(page, 'n');
    await expect.poll(() => timelineTop(page)).toBe(48);
    await focus(page, host);
    await press(page, 'n');
    expect(await timelineTop(page)).toBe(48);
    await focus(page, '#details-toggle');
    await pressEach(page, 'jk{}ggG');
    expect(await timelineTop(page)).toBe(48);
  });

  test('only focused transcript keys scroll it, while picker menus and text keep their keys', async ({
    page,
  }) => {
    await focus(page, '.timeline');
    await typeSequence(page, 'gg');
    await expect.poll(() => timelineTop(page)).toBe(0);
    await press(page, 'j');
    await expect.poll(() => timelineTop(page)).toBe(48);
    await press(page, '}');

    const afterMessage = await timelineTop(page);

    expect(afterMessage).toBeGreaterThan(48);
    await press(page, '{');
    expect(await timelineTop(page)).toBeLessThan(afterMessage);
    await press(page, 'G');
    await expect.poll(() => timelineTop(page)).toBeGreaterThan(100);

    const held = await readEarlier(page);

    await focus(page, host);
    await press(page, 'Enter');
    await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
    await press(page, 'j');
    await expect(page.locator(':focus')).toHaveAttribute('data-key', 'container');
    await press(page, 'Escape');
    expect(await timelineTop(page)).toBe(held);

    await focus(page, '.composer .cm-content');
    await pressEach(page, 'jk{}ggG');
    await expect(page.locator('.composer .cm-content')).toContainText('jk{}ggG');
    expect(await timelineTop(page)).toBe(held);
  });
});

test.describe('progress panels', () => {
  test.beforeEach(async ({ page, openFixture }) => open(page, openFixture, '?progress'));

  test('Ctrl+J from the transcript stops at a folded Checklist and Agents before the composer', async ({
    page,
  }) => {
    // Unpinned, so the transcript doesn't follow the panels' height as they open.
    const held = await readEarlier(page);

    await focus(page, '.timeline');
    await page.keyboard.press('Control+j');
    await toggle(page, 'Checklist');
    await page.keyboard.press('Control+j');
    await toggle(page, 'Agents');
    await page.keyboard.press('Control+j');
    await mode(page, 'normal');
    await page.keyboard.press('Control+k');
    await toggle(page, 'Agents');
    await page.keyboard.press('Control+k');
    await toggle(page, 'Checklist');

    // Folded, j and k stay on the toggle.
    await press(page, 'j');
    await press(page, 'k');
    await toggle(page, 'Checklist');
    expect(await timelineTop(page)).toBe(held);
  });

  test('j and k move through an expanded Checklist and Agents, and scroll the progress beside them', async ({
    page,
  }) => {
    // Unpinned, so the transcript doesn't follow the panels' height as they open.
    const held = await readEarlier(page);

    await focus(page, '.timeline');
    await page.keyboard.press('Control+j');
    await toggle(page, 'Checklist');
    await press(page, 'Enter');
    await expect(page.locator('.progress-group').first()).toHaveAttribute('data-expanded');
    await steps(page, 'j', ['Todo 0: in progress', 'Todo 1: pending', 'Todo 2: pending']);
    await steps(page, 'k', ['Todo 1: pending', 'Todo 0: in progress']);
    await press(page, 'k');
    await toggle(page, 'Checklist');
    await press(page, 'G');
    await focusedLabel(page, 'Todo 9: pending');
    await press(page, 'j');
    await focusedLabel(page, 'Todo 9: pending');

    await page.keyboard.press('Control+j');
    await toggle(page, 'Agents');
    await press(page, 'Enter');
    await steps(page, 'j', [
      'Open Scout: Working. Look into part 0',
      'Open Critic: Working. Look into part 1',
    ]);
    await page.keyboard.press('Control+k');
    await focusedLabel(page, 'Todo 9: pending');
    expect(await timelineTop(page)).toBe(held);

    // Off the rows, like on the Checklist's close button, j scrolls the progress list it's in.
    await page.locator('.conversation-progress').evaluate((element) => {
      element.scrollTop = 0;
    });
    await focus(page, '.progress-close[aria-label^="Close Checklist"]');
    await press(page, 'j');
    await expect
      .poll(() => page.locator('.conversation-progress').evaluate((element) => element.scrollTop))
      .toBe(48);
    expect(await timelineTop(page)).toBe(held);
  });
});
