/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { VmDoing } from '@visor/shared/vms/vm-protocol';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { useSnapshot } from '~/web/data/snapshots';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ChatVmNotice } from './VmNotice';

const vm = '/repos/bookshop';
const chat: ConversationSnapshot = activitySnapshot('waiting', '2026-12-01T10:00:00.000Z');
const { key } = chat.ticket;

const Chat = () => {
  const snapshot = useSnapshot(key);

  return snapshot.isSuccess ? <p>Loaded</p> : <ChatVmNotice vm={vm} snapshot={snapshot} />;
};

const open = (backend: { doing?: VmDoing; refusal?: string }) => {
  const started: unknown[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/vms/doing') {
      return Response.json(backend.doing ? { [vm]: backend.doing } : {});
    }

    if (pathname === '/api/vms/start') {
      started.push(await request.json());
      delete backend.doing;
      delete backend.refusal;

      return Response.json({ ok: true });
    }

    if (pathname !== `/api/tickets/${key}`) return undefined;

    return backend.refusal
      ? Response.json({ error: backend.refusal, code: 'unavailable' }, { status: 503 })
      : Response.json(chat);
  };

  return renderWebComponent(<Chat />, { handleRequest }).then((page) => ({ ...page, started }));
};

it('says once that the VM is stopped, and shows the chat after starting it', async () => {
  const page = await open({ doing: 'stopped', refusal: 'This chat’s VM is stopped.' });

  await page.user.click(await screen.findByRole('button', { name: 'Start the VM' }));
  await screen.findByText('Loaded');
  expect(page.started).toEqual([{ folder: vm }]);
});

it('has one message for a stopped VM', async () => {
  await open({ doing: 'stopped', refusal: 'This chat’s VM is stopped.' });
  await screen.findByRole('button', { name: 'Start the VM' });
  expect(screen.getAllByText(/VM is stopped/)).toHaveLength(1);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says why a chat in a VM that is gone cannot be read', async () => {
  await open({ refusal: 'This chat’s VM was deleted.' });
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('This chat’s VM was deleted.'),
  );
  expect(screen.queryByRole('button', { name: 'Start the VM' })).toBeNull();
});
