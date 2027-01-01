import type { Page } from '@playwright/test';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';
import { sidebarRouteDashboard } from '~/web/shell/sidebar-routes-data.fixture';

const SNAPSHOT = /^\/api\/tickets\/([^/]+)$/;
const SENT = /^\/api\/tickets\/([^/]+)\/messages$/;

const items = [...(sidebarRouteDashboard.tickets ?? []), ...(sidebarRouteDashboard.chats ?? [])];

const question = {
  id: 'asks',
  role: 'tool' as const,
  text: '',
  toolName: TOOL_NAMES.ask,
  toolCallId: 'asks',
  toolPhase: 'call' as const,
  toolArguments: JSON.stringify({
    question: 'Ship it today?',
    options: [{ label: 'Today' }, { label: 'Tomorrow' }],
  }),
};

const snapshotOf = (key: string): ConversationSnapshot | undefined => {
  const ticket = items.find((item) => item.key === key);
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  return (
    ticket && {
      ...snapshot,
      ticket,
      partial: '',
      messages:
        key === 'local-waiting'
          ? [question]
          : [{ id: 'said', role: 'assistant', text: `All done with **${ticket.summary}**.` }],
    }
  );
};

const open = async (page: Page, openFixture: OpenFixture, vim = true) => {
  const sent: unknown[] = [];
  const sidebar = sidebarRoutesBackend('', { held: Promise.resolve() });

  await page.addInitScript(
    (vim) =>
      localStorage.setItem('visor:preferences:app', JSON.stringify({ state: { vim }, version: 1 })),
    vim,
  );
  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);
    const snapshot = snapshotOf(SNAPSHOT.exec(pathname)?.[1] ?? '');

    if (snapshot) return Response.json(snapshot);

    if (pathname === AUTH_ENDPOINTS.session) {
      return Response.json({ authenticated: true, requiresAuth: false });
    }

    const to = SENT.exec(pathname)?.[1];

    if (!to) return sidebar.handleRequest(request);

    sent.push({ to, ...(await request.json()) });

    return Response.json({ ok: true });
  });
  await page.setViewportSize({ width: 1280, height: 700 });
  await openFixture(new URL('../dashboard/Workspace.fixture.tsx', import.meta.url), {
    search: '?at=/chat',
  });
  await expect(row(page, 'Waiting for direction')).toBeVisible();

  return sent;
};

const row = (page: Page, title: string) =>
  page.locator('.desktop-ticket-sidebar [data-peek]').filter({ hasText: title }).first();

const peek = (page: Page) => page.getByRole('region', { name: 'Quick peek' });

test('resting on a row shows it, moving on follows, and leaving puts it away', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await row(page, 'Standup').hover();
  await expect(peek(page)).toContainText('All done with Standup.');
  await expect(peek(page)).toContainText('Fixture');

  const [card, sidebar] = await Promise.all([
    peek(page).boundingBox(),
    page.locator('.desktop-ticket-sidebar').boundingBox(),
  ]);

  expect(card?.x).toBe((sidebar?.x ?? 0) + (sidebar?.width ?? 0) + 8);

  await row(page, 'Project response').hover();
  await expect(peek(page)).toContainText('All done with Project response.');
  await peek(page).hover();
  await expect(peek(page)).toBeVisible();
  await page.mouse.move(1200, 650);
  await expect(peek(page)).toHaveCount(0);
});

test('a question is answered from the card, without opening the chat', async ({
  page,
  openFixture,
}) => {
  const sent = await open(page, openFixture);

  await row(page, 'Waiting for direction').hover();
  await expect(peek(page)).toContainText('Ship it today?');
  await peek(page).getByRole('button', { name: 'Tomorrow' }).click();
  await expect(peek(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ to: 'local-waiting', content: 'Tomorrow' }]);
  await expect(page.locator('.new-chat-splash')).toBeVisible();
});

test('a typed reply holds the card open until it is sent', async ({ page, openFixture }) => {
  const sent = await open(page, openFixture);

  await row(page, 'Standup').hover();
  await peek(page).getByRole('textbox', { name: 'Reply' }).fill('Thanks');
  await page.mouse.move(1200, 650);
  await expect(peek(page).getByRole('textbox')).toHaveValue('Thanks');
  await page.keyboard.press('Enter');
  await expect(peek(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ to: 'chat-finished', content: 'Thanks' }]);
});

for (const [name, vim, key] of [
  ['K in Vim mode', true, 'Shift+K'],
  ['Space without it', false, 'Space'],
] as const) {
  test(`${name} peeks at the focused row, follows it, and Esc closes`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, vim);
    await row(page, 'Resolve blocker').focus();
    await page.keyboard.press(key);
    await expect(peek(page)).toContainText('All done with Resolve blocker.');
    await page.keyboard.press('ArrowDown');
    await expect(peek(page)).toContainText('Ship it today?');
    await page.keyboard.press('Tab');
    await expect(peek(page).getByRole('button', { name: 'Today' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(peek(page)).toHaveCount(0);
    await expect(row(page, 'Waiting for direction')).toBeFocused();
  });
}

test('answering with the keyboard gives the row its focus back', async ({ page, openFixture }) => {
  const sent = await open(page, openFixture);

  await row(page, 'Waiting for direction').focus();
  await page.keyboard.press('Shift+K');
  await expect(peek(page)).toContainText('Ship it today?');
  await page.keyboard.press('Tab');
  await expect(peek(page).getByRole('button', { name: 'Today' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(peek(page)).toHaveCount(0);
  expect(sent).toMatchObject([{ to: 'local-waiting', content: 'Today' }]);
  await expect(row(page, 'Waiting for direction')).toBeFocused();
});

test('a row at the bottom keeps its whole card on screen', async ({ page, openFixture }) => {
  await open(page, openFixture);
  await page.setViewportSize({ width: 1280, height: 340 });
  await row(page, 'Project response').hover();
  await expect(peek(page)).toContainText('All done with Project response.');

  const box = await peek(page).boundingBox();

  expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(328);
});
