import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

import { serveSyntaxWorker } from '~/web/testing/syntax-worker.fixture';

// Stays in a browser: it types into the CodeMirror composer and checks computed colors and phone
// layout.

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  vim = false,
) => {
  await serveSyntaxWorker(page);
  await openFixture(new URL('./ShellComposer.fixture.tsx', import.meta.url), {
    search: vim ? '?vim' : '',
  });
  await content(page).focus();
};

const HELD_FROM = new Date('2026-01-01T09:00:00Z');

const content = (page: Page) => page.locator('.cm-content');

const badge = (page: Page) => page.locator('.bash-toggle');

const enterShell = async (page: Page) => {
  await page.keyboard.insertText('!');
  await expect(badge(page)).toHaveText('bash');
};

const shellCommand = (page: Page) => page.locator('.shell-command');

// The color a CSS value computes to, as an element's computed color reads.
const computedColor = (page: Page, value: string) =>
  page.evaluate((color) => {
    const probe = document.body.appendChild(document.createElement('i'));

    probe.style.color = color;

    const computed = getComputedStyle(probe).color;

    probe.remove();

    return computed;
  }, value);

test.describe('at 1024px', () => {
  test.use({ viewport: { width: 1024, height: 800 } });

  test('bang enters bash with syntax colors and a magenta ring, and only Backspace leaves it', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await enterShell(page);
    await expect(content(page)).toHaveText('');
    await page.keyboard.insertText('printf "$HOME" # hello');
    await expect(
      page.locator('.composer-editor[data-bash] .cm-line span[style]').first(),
    ).toBeAttached();
    await expect(page.locator('.cm-scroller')).toHaveCSS('font-family', /JetBrains/);

    const purple = await computedColor(page, 'var(--purple)');
    const ring = page.locator('.composer');

    await expect(ring).not.toHaveCSS('outline-style', 'none');
    await expect(ring).toHaveCSS('outline-color', purple);
    await expect(badge(page)).toHaveCSS('color', purple);
    // Escape belongs to Vim's normal mode, so the command and the mode stay.
    await page.keyboard.press('Escape');
    await expect(badge(page)).toHaveText('bash');
    await expect(content(page)).toHaveText('printf "$HOME" # hello');

    // Deleting the command keeps the mode; one more Backspace past the start leaves it.
    for (const _ of 'printf "$HOME" # hello') await page.keyboard.press('Backspace');

    await expect(content(page)).toHaveText('');
    await expect(badge(page)).toHaveText('bash');
    await page.keyboard.press('Backspace');
    await expect(badge(page)).toHaveCount(0);
  });

  test('Enter adds the owner command and output, double bang marks it not shared', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await enterShell(page);
    await page.keyboard.insertText('!');
    await expect(badge(page)).toHaveText('bash, not shared');
    // Its name as a screen reader or voice control has it.
    await expect(badge(page)).toHaveAccessibleName(/^bash, not shared/);
    await expect(content(page)).toHaveText('');
    await page.keyboard.insertText('printf private');
    await page.keyboard.press('Enter');
    await expect(shellCommand(page)).toContainText('Not shared');
    await expect(shellCommand(page)).toContainText('Exit 0');
    await expect(shellCommand(page).locator('.tool-code').first()).toHaveText('printf private');
    await shellCommand(page).locator('summary').click();
    await expect(shellCommand(page).locator('details')).toContainText('fixture-output');
  });

  test('shell disables slash and mention completion and Ctrl+C stops the command', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await enterShell(page);
    await page.keyboard.insertText('/he');
    await expect(content(page)).toHaveText('/he');
    await expect(page.locator('.slash-menu')).toHaveCount(0);
    await page.keyboard.press('Meta+a');
    await page.keyboard.insertText('@to');
    await expect(content(page)).toHaveText('@to');
    await expect(content(page)).not.toHaveAttribute('role', 'combobox');
    await page.keyboard.press('Control+c');
    await expect(page.locator('[data-stops]')).toHaveAttribute('data-stops', '1');
  });

  test('Vim still edits a shell command', async ({ page, openFixture }) => {
    // Vim drops the first j of jj after a moment of the page's time, which stands still here.
    await page.clock.install({ time: HELD_FROM });
    await page.clock.pauseAt(new Date(HELD_FROM.getTime() + 1000));
    await open(page, openFixture, true);
    await expect(page.locator('.composer')).toHaveAttribute('data-vim', 'insert');
    await enterShell(page);
    await page.keyboard.insertText('printf hi');
    await typeSequence(page, 'jj');
    await expect(page.locator('.composer')).toHaveAttribute('data-vim', 'normal');
    await page.keyboard.press('x');
    await expect(content(page)).toHaveText('printf h');
    await expect(badge(page)).toHaveText('bash');
  });
});

test.describe('at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  test('bash badge, touch exit and long entries fit at 390px', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await enterShell(page);
    await badge(page).click();
    await expect(badge(page)).toHaveText('bash, not shared');
    await expect(badge(page)).not.toHaveCSS('display', 'none');
    await page.getByRole('button', { name: 'Exit shell mode' }).click();
    await expect(badge(page)).toHaveCount(0);
    await content(page).focus();
    await enterShell(page);
    await page.keyboard.insertText('printf ' + 'long-command'.repeat(30));
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(shellCommand(page)).toBeAttached();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
