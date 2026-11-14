// In a real browser: Code's file tree stands in for the sidebar, and Needs you stays out of it.
import type { Page } from '@playwright/test';

import {
  attention,
  attentionGeometry,
  expandedAttention,
  expect,
  navigate,
  test,
} from '@/web/shell/sidebar-routes-page.fixture';

const needsYouInSheet = (page: Page) =>
  page.locator('.side-sheet-overlay [role="grid"][aria-label="Needs you"]');

test('keeps Needs you out of Code on a desktop', async ({ page, openSidebar }) => {
  await openSidebar();
  await navigate(page, 'Code', '/code');
  expect(await attentionGeometry(page)).toMatchObject({ visible: false, rowVisible: false });
  await expect(page.locator('.code-tree-pane .sidebar-priority')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 700 }, isMobile: true });

  test('keeps Code mobile attention in its navigation sheet instead of adding another file-tree section', async ({
    page,
    openSidebar,
  }) => {
    await openSidebar('', { width: 390, height: 700 });
    await navigate(page, 'Code', '/code');
    expect(await attention(page)).toEqual(expandedAttention);
    expect(await attentionGeometry(page)).toMatchObject({
      visible: true,
      rowVisible: true,
      inCode: false,
    });
    await expect(needsYouInSheet(page)).toHaveCount(1);
  });
});

test('keeps focus-mode navigation intentionally hidden until its tickets sheet is opened', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?focus');
  expect(await attentionGeometry(page)).toMatchObject({
    visible: false,
    rowVisible: false,
    inCode: false,
  });
  await page.locator('[aria-label="Open navigation"]').click();
  await expect(needsYouInSheet(page)).toHaveCount(1);
  expect(await attentionGeometry(page)).toMatchObject({
    visible: true,
    rowVisible: true,
    inCode: false,
  });
});

test("collapses Code's file tree from the rail, where other views collapse the sidebar", async ({
  page,
  openSidebar,
}) => {
  const toggle = page.locator('.sidebar-rail .sidebar-toggle');

  const place = async () => {
    const { x = 0, y = 0, width = 0, height = 0 } = (await toggle.boundingBox()) ?? {};

    return { x, y, width, height };
  };

  await openSidebar();
  await page.evaluate(() => document.documentElement.setAttribute('data-desktop-frame', ''));
  await navigate(page, 'Chats', '/chat');
  await expect(toggle).toHaveAttribute('aria-label', 'Collapse sidebar');

  const sidebar = await place();

  await navigate(page, 'Code', '/code');
  await expect(page.locator('.code-tree-pane')).toBeAttached();
  await expect(toggle).toHaveAttribute('aria-label', 'Collapse files');
  expect(await place()).toEqual(sidebar);
  expect(await page.locator('.code-toolbar').innerText()).not.toContain('Files');
  await expect(page.locator('.code-toolbar .diff-tree-toggle')).toHaveCSS('display', 'none');

  await toggle.click();
  await expect(page.locator('.code-tree-pane')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-label', 'Show files');
});
