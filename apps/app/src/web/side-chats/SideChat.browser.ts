import { expect, test } from '@visor/testing/browser.fixture';
import { z } from 'zod';

// Stays in a browser: /btw is typed and sent from the CodeMirror composer.

const requestsSchema = z.array(
  z.object({
    method: z.string(),
    path: z.string(),
    body: z.record(z.string(), z.unknown()).optional(),
  }),
);

test('/btw opens a side chat about the conversation without sending it anything', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./SideChat.fixture.tsx', import.meta.url));

  const content = page
    .getByRole('region', { name: 'Conversation', exact: true })
    .locator('.cm-content');

  const drawer = page.locator('.side-chat [role="dialog"]');

  await content.focus();
  await page.keyboard.insertText('/btw why three retries?');
  await page.keyboard.press('Enter');
  await expect(drawer).toContainText('caps them at three');

  const sent = requestsSchema.parse(await page.evaluate('window.sideChatRequests'));
  const started = sent.find(({ method, path }) => method === 'POST' && path === '/api/chats');

  expect(started?.body).toMatchObject({
    content: 'why three retries?',
    folder: '/project-a',
    mode: 'folder',
  });
  expect(started?.body?.context).toContain('"Fix the flaky deploy" (chat-parent, /chat/');
  expect(started?.body?.context).toContain(
    'Owner: The deploy keeps failing on Tower.\n\nVisor: It retries the upload three times',
  );
  expect(started?.body?.context).not.toContain('Stage instructions');
  // The running conversation gets nothing: no message, no stop.
  expect(
    sent.filter(
      ({ method, path }) => method !== 'GET' && path.startsWith('/api/tickets/chat-parent'),
    ),
  ).toEqual([]);
  await expect(drawer).toContainText('why three retries?');
  await expect(content).not.toContainText('/btw');

  await page.locator('.side-chat [aria-label="Close side chat"]').click();
  await expect(page.locator('.side-chat')).toHaveCount(0);
});
