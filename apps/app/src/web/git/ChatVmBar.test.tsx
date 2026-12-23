/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ChatVmBar } from './ChatVmBar';

const vm = {
  name: 'devvm-shop',
  running: true,
  network: 'allowlist',
  image: 'base',
  desktop: false,
};

const open = (folder: string) => {
  const asked: unknown[] = [];

  const page = renderWebComponent(<ChatVmBar ticketKey="chat-1" />, {
    dashboard: { ...dashboard, chats: [{ ...generalTicket, key: 'chat-1', vm: folder }] },
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/tools') return Response.json({ gh: true, cli: [], vm: true });

      if (pathname === '/api/vms') {
        asked.push('list');

        return Response.json([
          { ...vm, folder: '/work/copy', clone: true },
          { ...vm, folder: '/work', clone: false },
        ]);
      }

      if (pathname !== '/api/vms/bring-back') return undefined;

      asked.push(await request.json());

      return Response.json({ message: 'Brought 2 commits back to PROJ-1' });
    },
  });

  return page.then((opened) => ({ ...opened, asked }));
};

it('brings the commits of a chat’s VM back', async () => {
  const { user, asked } = await open('/work/copy');

  await user.click(await screen.findByRole('button', { name: 'Bring commits back' }));
  await waitFor(() => expect(asked).toEqual(['list', { folder: '/work/copy' }]));
});

it('offers nothing for a VM that works on this computer’s files', async () => {
  const { asked } = await open('/work');

  await waitFor(() => expect(asked).toEqual(['list']));
  expect(screen.queryByRole('button')).toBeNull();
});
