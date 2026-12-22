/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { dashboard, withSections } from '@visor/shared/home/dashboard.fixture';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { useDashboardPart } from '~/web/data/dashboard';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { useSnapshot } from '~/web/data/snapshots';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ChatVmNotice } from './VmNotice';

const chat: ConversationSnapshot = activitySnapshot('waiting', '2026-12-01T10:00:00.000Z');
const { key } = chat.ticket;

const listing = (state: Pick<Ticket, 'vmState'>) => ({
  ...dashboard,
  chats: [{ ...chat.ticket, ...state }],
});

const Chat = () => {
  const snapshot = useSnapshot(key);

  const vmState = useDashboardPart((home) =>
    conversationsOf(home).find((ticket) => ticket.key === key),
  ).data?.vmState;

  return snapshot.isSuccess ? (
    <p>Loaded</p>
  ) : (
    <ChatVmNotice chatKey={key} vmState={vmState} snapshot={snapshot} />
  );
};

type Backend = { vmState?: Ticket['vmState']; refusal?: { error: string; code: string } };

const STOPPED = { error: 'This chat’s VM is stopped.', code: 'vm-stopped' };

const open = async ({ vmState, refusal }: Backend) => {
  const backend = { refusal };
  const started: string[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === `/api/tickets/${key}/start-again`) {
      started.push(pathname);
      delete backend.refusal;

      return Response.json({ ok: true });
    }

    if (pathname !== `/api/tickets/${key}`) return undefined;

    return backend.refusal ? Response.json(backend.refusal, { status: 503 }) : Response.json(chat);
  };

  const page = await renderWebComponent(<Chat />, {
    dashboard: listing({ vmState }),
    handleRequest,
  });

  return { ...page, backend, started };
};

it('says once that the VM is stopped, and shows the chat after starting it', async () => {
  const page = await open({ vmState: 'stopped', refusal: STOPPED });

  await page.user.click(await screen.findByRole('button', { name: 'Start the VM' }));
  await screen.findByText('Loaded');
  expect(page.started).toHaveLength(1);
});

it('offers to start the VM of a chat that is not listed, as an archived one', async () => {
  await open({ refusal: STOPPED });
  await screen.findByRole('button', { name: 'Start the VM' });
  expect(screen.getAllByText(/VM is stopped/)).toHaveLength(1);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says how far the VM is, and shows the chat once it is ready', async () => {
  const page = await open({ vmState: 'packages', refusal: STOPPED });

  await screen.findByText(/Installing the project’s packages/);
  delete page.backend.refusal;
  act(() => {
    page.queryClient.setQueryData(DASHBOARD_KEY, withSections(listing({})));
  });
  await screen.findByText('Loaded');
});

it('says why a chat in a VM that is gone cannot be read', async () => {
  await open({ refusal: { error: 'This chat’s VM was deleted.', code: 'unavailable' } });
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('This chat’s VM was deleted.'),
  );
  expect(screen.queryByRole('button', { name: 'Start the VM' })).toBeNull();
});
