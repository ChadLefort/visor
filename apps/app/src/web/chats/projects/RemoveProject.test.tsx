/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { manyArchivedChats } from '~/web/archive/archived-backend.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { RemoveProject } from './RemoveProject';

const site = { path: '/home/owner/development/site', name: 'site' };

it('says how many chats go with a project, past any page of archived ones', async () => {
  const chats = manyArchivedChats({ ...generalTicket, kind: 'chat', repository: site.path }, 250);

  await renderWebComponent(<RemoveProject project={site} onClose={() => {}} />, {
    handleRequest: (request) => {
      const url = new URL(request.url);

      if (url.pathname !== '/api/projects/chats') return undefined;

      const path = url.searchParams.get('path');

      return Response.json({ chats: chats.filter((chat) => chat.repository === path).length });
    },
  });

  expect((await screen.findByText(/deleted too/)).textContent).toContain(
    'Its 250 chats are deleted too.',
  );
});
