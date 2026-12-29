/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { RunToolbar } from './RunToolbar';

const chat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-tests',
  repository: '/repos/bookshop',
  workspace: '/repos/bookshop',
};

const actionsOf = async (ticket: Ticket) => {
  window.visorEditor = {} as NonNullable<typeof window.visorEditor>;
  restoreAfterTest(() => {
    Reflect.deleteProperty(window, 'visorEditor');
  });

  const page = await renderWebComponent(<RunToolbar ticket={ticket} />);

  await page.user.click(screen.getByRole('button', { name: 'More conversation actions' }));

  const names = (await screen.findAllByRole('menuitem')).map((item) => item.textContent ?? '');

  page.unmount();

  return names.filter((name) => /^(Fork to Pi|Open in)/.test(name));
};

it('offers a fork and an editor only for a chat whose files are on this computer', async () => {
  expect(await actionsOf(chat)).toHaveLength(2);
  expect(await actionsOf({ ...chat, workspace: '/in-vm/repos/bookshop' })).toEqual([]);

  const { workspace: _none, ...starting } = chat;

  expect(await actionsOf({ ...starting, workspaceRuntime: 'vm' })).toEqual([]);
});
