/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard as dashboardFixture, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { closeSideChat } from '~/web/side-chats/side-chat';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { usePullSendNow } from './pull-send';

const pull = { repository: 'owner/app', url: 'https://github.com/owner/app/pull/7' };

const comment = {
  id: 'comment',
  path: 'src/app.ts',
  line: 2,
  text: 'const b = 3;',
  note: 'Why three?',
};

const Send = () => {
  const { sendNow } = usePullSendNow(pull);

  return (
    <button type="button" onClick={() => sendNow.send(comment)}>
      Send
    </button>
  );
};

const dashboard = (projects: string[], tickets: Dashboard['tickets'] = []) =>
  ({
    ...dashboardFixture,
    tickets,
    projects: projects.map((path) => ({ path, name: 'Storefront' })),
  }) as unknown as Dashboard;

afterEach(closeSideChat);

const sending = async (shown: Dashboard) => {
  const requests: { path: string; body: Record<string, unknown> }[] = [];

  const view = await renderWebComponent(<Send />, {
    dashboard: shown,
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/dashboard') return Response.json(shown);

      if (pathname === '/api/conversations/archived') return Response.json({ items: [], total: 0 });

      if (request.method === 'GET') return undefined;

      requests.push({ path: pathname, body: await request.json() });

      return Response.json({ key: 'chat-side', summary: 'Why three?' });
    },
  });

  await view.user.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(requests).toHaveLength(1));

  return requests;
};

test('a new side chat starts with the comment, linked to the pull request, in its project', async () => {
  const [started] = await sending(dashboard(['/projects/app']));

  expect(started?.path).toBe('/api/chats');
  expect(started?.body).toMatchObject({
    folder: '/projects/app',
    mode: 'folder',
    vm: null,
    links: { pullRequests: [pull.url] },
  });
  expect(String(started?.body.content)).toStartWith('Why three?\n\nOn https://github.com');
  expect(String(started?.body.content)).toContain(
    '`src/app.ts:2`\n```typescript\nconst b = 3;\n```',
  );
});

test('two checkouts of the repository leave it a plain chat, rather than guessing', async () => {
  const [started] = await sending(dashboard(['/a/app', '/b/app']));

  expect(started?.path).toBe('/api/chats');
  expect(started?.body.folder).toBeUndefined();
});

test('a linked conversation gets the comment as a message', async () => {
  const linked = {
    ...generalTicket,
    key: 'chat-linked',
    pullRequest: { number: 7, url: pull.url },
  };

  const [sent] = await sending(dashboard([], [linked]));

  expect(sent?.path).toBe('/api/tickets/chat-linked/messages');
  expect(String(sent?.body.content)).toStartWith('Why three?');
});
