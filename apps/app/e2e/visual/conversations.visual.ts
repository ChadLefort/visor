import type { Page } from '@playwright/test';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import {
  capture,
  capturePart,
  chatPath,
  expect,
  inEachTheme,
  linkPicker,
  LOGIN_CHAT,
  openLinkPicker,
  test,
  WIDE,
} from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

const openLoginChat = async (page: Page) => {
  await visit(page, await chatPath(page.request, LOGIN_CHAT));
  await expect(messages(page).getByRole('table')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Failed Checks' })).toBeVisible();
};

const messages = (page: Page) => page.getByRole('region', { name: 'Conversation messages' });

const openTicket = async (page: Page, key: string, stage: RegExp) => {
  await visit(page, `/development/${key}`);
  await expect(
    page
      .getByRole('region', { name: 'Development lifecycle' })
      .getByRole('listitem')
      .filter({ hasText: stage }),
  ).toBeVisible();
  await expect(messages(page).getByRole('article').first()).toBeVisible();
};

inEachTheme((shot) => {
  test('a chat with tool calls, code and a table', async ({ page }) => {
    await openLoginChat(page);
    await capture(page, shot('chat.png'));
  });

  test("a chat's link picker", async ({ page }) => {
    await openLoginChat(page);
    await openLinkPicker(page);
    await capturePart(linkPicker(page), shot('chat-link-picker.png'));

    await linkPicker(page)
      .getByRole('menu')
      .evaluate((menu) => menu.scrollTo({ top: menu.scrollHeight }));
    await expect(linkPicker(page).getByRole('menuitemcheckbox').last()).toBeInViewport();
    await capturePart(linkPicker(page), shot('chat-link-picker-end.png'));

    await page.keyboard.type('TEST-428');
    await expect(
      linkPicker(page).getByRole('menuitemcheckbox', { name: /^TEST-428/ }),
    ).toHaveAttribute('aria-checked', 'true');
    await capturePart(linkPicker(page), shot('chat-link-picker-linked.png'));
  });

  test('a ticket waiting on approval', async ({ page }) => {
    await openTicket(page, 'TEST-436', /^Branch\s*Needs approval/);
    await expect(page.getByRole('button', { name: 'Start Branch' })).toBeVisible();
    await page.getByRole('button', { name: /^Checklist/ }).click();
    await expect(page.getByText('Write the implementation plan')).toBeVisible();
    await capture(page, shot('ticket-approval.png'));
  });
});

test('a ticket in Development', async ({ page }) => {
  await visit(page, '/development/TEST-428');

  await expect(page.getByRole('button', { name: 'Start Publish' })).toBeVisible();
  await capture(page, 'one-dark-development-ticket.png');
});

// Later in its workflow, in its own worktree, whose folder is under the demo's temporary HOME.
test('a ticket blocked on a question', async ({ page }) => {
  await openTicket(page, 'TEST-431', /^Review\s*Blocked/);
  await expect(
    page
      .getByRole('region', { name: 'Stage activity' })
      .getByText(/^Should the banner be dismissible/),
  ).toBeVisible();
  await capture(page, 'one-dark-ticket-blocked.png', [page.getByText(/visor-demo-/)]);
});

test('the model picker', async ({ page }) => {
  await openLoginChat(page);
  await page.locator('[aria-label^="Model (applies"]').click();

  const picker = page.getByRole('dialog', { name: 'Model' });

  await expect(picker.getByRole('status')).toHaveText('6 of 6 models');
  await capturePart(picker, 'one-dark-model-picker.png');
});

for (const [menu, typed] of [
  ['Mentions', '@'],
  ['Commands', '/'],
] as const)
  test(`the composer's ${menu.toLowerCase()} menu`, async ({ page }) => {
    await openLoginChat(page);
    await page.getByRole('region', { name: 'Conversation' }).getByRole('textbox').last().click();
    await page.keyboard.type(typed);

    const list = page.getByRole('listbox', { name: menu });

    await expect(list.getByRole('option').first()).toBeVisible();
    await capturePart(list, `one-dark-composer-${menu.toLowerCase()}.png`);
  });

test("a chat's changes", async ({ page }) => {
  await openLoginChat(page);
  await page.getByRole('button', { name: 'More conversation actions' }).click();
  await page.getByRole('menuitem', { name: 'Git' }).click();

  const changes = page.locator('.run-panel');

  await expect(changes.getByRole('treeitem', { name: 'login.ts' })).toBeVisible();
  await capturePart(changes, 'one-dark-chat-changes.png');
});

test('an artifact', async ({ page }) => {
  await openLoginChat(page);
  await messages(page)
    .getByRole('button', { name: /Login redirect flow/ })
    .click();

  const artifact = page.getByRole('dialog', { name: 'Login redirect flow' });

  // It draws in its own frame, sandboxed from the app. The source in the frame already says
  // "next set?", and Mermaid empties it while its diagram's code loads from the CDN, so only the
  // drawn diagram says it's ready.
  await expect(
    artifact.frameLocator('iframe').locator('pre.mermaid > svg').getByText('next set?'),
  ).toBeVisible();
  // When the chat made it.
  await capturePart(artifact, 'one-dark-artifact.png', [artifact.getByText(/^Diagram ·/)]);
});

test.describe('wide', () => {
  test.use({ viewport: WIDE });

  test('a ticket with its run details', async ({ page }) => {
    await openTicket(page, 'TEST-436', /^Branch\s*Needs approval/);
    await capture(page, 'one-dark-wide-ticket-approval.png');
  });
});
