import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';

const FIXTURE = new URL('./Workspace.fixture.tsx', import.meta.url);

const open = async (page: Page, openFixture: OpenFixture, at: string) => {
  await fakeBackend(page, sidebarRoutesBackend('', { held: Promise.resolve() }).handleRequest);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFixture(FIXTURE, { search: `?at=${encodeURIComponent(at)}` });
};

test('a page without a conversation leaves focus, so the next chat opens unfocused', async ({
  page,
  openFixture,
}) => {
  const sidebar = page.locator('.desktop-ticket-sidebar');

  await open(page, openFixture, '/chat/chat-finished?zen=true');
  await expect(page.locator('.app-shell')).toHaveClass(/zen-mode/);

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'New chat' }).click();
  await expect(page.locator('.app-shell')).not.toHaveClass(/zen-mode/);

  await sidebar.getByText('Standup').click();
  await expect(page.getByRole('heading', { name: 'Standup' })).toBeVisible();
  await expect(page.locator('.app-shell')).not.toHaveClass(/zen-mode/);
});

test('a view that opens its newest item keeps focus', async ({ page, openFixture }) => {
  await open(page, openFixture, '/development?zen=true');
  await expect(page.getByRole('button', { name: 'Exit focus conversation' })).toBeVisible();
  await expect(page.locator('.app-shell')).toHaveClass(/zen-mode/);
});
