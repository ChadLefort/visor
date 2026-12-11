import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';
import { renderToStaticMarkup } from 'react-dom/server';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { ProjectList } from './ProjectList';

const project = { path: '/repos/site', name: 'site' };

const chat: Ticket = {
  ...generalTicket,
  key: 'chat-1',
  kind: 'chat',
  summary: 'Fix the header',
  repository: project.path,
};

const render = async (chats = [chat]) => {
  const client = new QueryClient();
  const data = withSections({ ...dashboard, projects: [project], chats });

  client.setQueryData(DASHBOARD_KEY, data);

  const root = createRootRoute({ component: Outlet });

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <ProjectList dashboard={data} selected="" onSelect={() => {}} />,
  });

  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  client.clear();

  return html;
};

it('folds the whole list from its heading and each project from its name', async () => {
  const html = await render();
  const section = /aria-controls="([^"]+)"[^>]*>.*?Projects</.exec(html)?.[1];
  const chats = /class="project-toggle[^"]*"[^>]*aria-controls="([^"]+)"/.exec(html)?.[1];

  expect(section).toBeDefined();
  expect(html).toContain(`<div id="${section}" class="ticket-section">`);
  expect(chats).toBeDefined();
  expect(html).toMatch(
    new RegExp(`id="${chats}" class="conversation-list project-chats"[^>]*>.*Fix the header`),
  );
  // Vim's j and k stop on the project too, so Enter folds it.
  expect(html).toMatch(/<button data-vim-item="true" class="project-toggle/);
});

it('lists chats in a repository that is not a project under its directory name', async () => {
  const continued: Ticket = {
    ...chat,
    key: 'chat-2',
    summary: 'Continue PROJ-7',
    repository: '/repos/workspace/',
  };

  const html = await render([chat, continued]);

  expect(html).toMatch(
    /aria-label="workspace".*title="\/repos\/workspace\/">workspace<.*Continue PROJ-7/,
  );
  expect(html).toContain('New chat in workspace');
  expect(html).not.toContain('More actions for workspace');
  expect(html).toContain('More actions for site');
});
