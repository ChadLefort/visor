import { expect, spyOn, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { closeSideChat, NEW_SIDE_CHAT } from '~/web/side-chats/side-chat';

import { sendPullComment } from './pull-send';

const pull = { repository: 'owner/app', url: 'https://github.com/owner/app/pull/7' };

const comment = {
  id: 'comment',
  path: 'src/app.ts',
  line: 2,
  text: 'const b = 3;',
  note: 'Why three?',
};

const dashboard = (projects: string[]) =>
  ({
    tickets: [],
    projects: projects.map((path) => ({ path, name: 'Storefront' })),
  }) as unknown as Dashboard;

const sending = async (to: string, projects: string[]) => {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  const client = new QueryClient();

  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        requests.push({
          path: new URL(url, 'http://pi.test').pathname,
          body: JSON.parse(typeof init?.body === 'string' ? init.body : ''),
        });

        return Response.json({ key: 'chat-side', summary: 'Why three?' });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  try {
    await sendPullComment(client, dashboard(projects), pull, to, comment);
  } finally {
    fetch.mockRestore();
    client.clear();
    closeSideChat();
  }

  return requests;
};

test('a new side chat starts with the comment, linked to the pull request, in its project', async () => {
  const [started] = await sending(NEW_SIDE_CHAT, ['/projects/app']);

  expect(started?.path).toBe('/api/chats');
  expect(started?.body).toMatchObject({
    folder: '/projects/app',
    mode: 'folder',
    links: { pullRequest: pull.url },
  });
  expect(String(started?.body.content)).toStartWith('Why three?\n\nOn https://github.com');
  expect(String(started?.body.content)).toContain(
    '`src/app.ts:2`\n```typescript\nconst b = 3;\n```',
  );

  // Two checkouts of the repository leave it a plain chat, rather than guessing.
  expect((await sending(NEW_SIDE_CHAT, ['/a/app', '/b/app']))[0]?.body.folder).toBeUndefined();
});

test('a linked conversation gets the comment as a message', async () => {
  const [sent] = await sending('chat-linked', []);

  expect(sent?.path).toBe('/api/tickets/chat-linked/messages');
  expect(String(sent?.body.content)).toStartWith('Why three?');
});
