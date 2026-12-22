/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { useState } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { RemoveTicket } from './RemoveTicket';

const chat: Ticket = { ...generalTicket, key: 'chat-1', kind: 'chat', summary: 'Fix the header' };

const refusal =
  "Visor couldn't stop the dev servers in /work/fix-header. Visor couldn't run the visor CLI. They may still be running: run visor ports to list them and visor kill with a port to stop one. Try again to remove it anyway.";

test('a Remove that leaves dev servers running says so in the dialog, and the next one removes it', async () => {
  const requests: string[] = [];
  const onOpenChange = mock<(open: boolean) => void>();
  const onRemoved = mock<(key: string) => void>();

  const { user } = await renderWebComponent(
    <RemoveTicket ticket={chat} isOpen onOpenChange={onOpenChange} onRemoved={onRemoved} />,
    {
      handleRequest: (request) => {
        const path = new URL(request.url).pathname;

        if (path !== '/api/tickets/chat-1/remove') return Response.json({});

        requests.push(path);

        return requests.length === 1
          ? Response.json({ error: refusal, code: 'managed-conflict' }, { status: 409 })
          : Response.json({ ok: true });
      },
    },
  );

  await user.click(await screen.findByRole('button', { name: 'Remove' }));

  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(onRemoved).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Remove' }));

  await waitFor(() => expect(onRemoved).toHaveBeenCalledWith('chat-1'));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(requests).toHaveLength(2);
});

test('a refusal is gone when the dialog opens again', async () => {
  const Reopened = () => {
    const [open, setOpen] = useState(true);

    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open again
        </button>
        <RemoveTicket ticket={chat} isOpen={open} onOpenChange={setOpen} />
      </>
    );
  };

  const { user } = await renderWebComponent(<Reopened />, {
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/tickets/chat-1/remove'
        ? Response.json({ error: refusal, code: 'managed-conflict' }, { status: 409 })
        : Response.json({}),
  });

  await user.click(await screen.findByRole('button', { name: 'Remove' }));
  await screen.findByText(refusal);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(await screen.findByRole('button', { name: 'Open again' }));

  expect(await screen.findByRole('button', { name: 'Remove' })).toBeTruthy();
  expect(screen.queryByText(refusal)).toBeNull();
});

const orchestrator: Ticket = {
  ...chat,
  key: 'chat-split',
  summary: 'Split this into two conversations',
  runs: [
    {
      key: 'chat-split-studio',
      title: 'Note from Studio',
      state: 'handed-back',
      instance: { url: 'https://studio.example.test', name: 'Studio', key: 'chat-there' },
    },
  ],
};

const runHere = (state: 'working' | 'handed-back'): Ticket => ({
  ...chat,
  key: 'chat-here',
  summary: 'Note from this Mac',
  runOf: { key: 'chat-split', summary: orchestrator.summary, state },
});

const HERE_RUN = { key: 'chat-here', title: 'Note from this Mac', live: false };

const STUDIO_RUN = {
  key: 'chat-split-studio',
  title: 'Note from Studio',
  live: false,
  instance: 'Studio',
};

type Removable = { key: string; title: string; live: boolean; instance?: string };

const OFF = 'Left off, its runs stay as conversations of their own.';

const choice = (label: string, description: string, ticked: boolean) => ({
  label,
  description,
  off: OFF,
  ticked,
});

const removeOrchestrator = async (
  ticket: Ticket,
  here: Ticket | undefined,
  runs: Removable[],
  offered: ReturnType<typeof choice>,
  stayed: string[] = [],
) => {
  const sent: unknown[] = [];

  const view = await renderWebComponent(
    <>
      <RemoveTicket ticket={ticket} isOpen onOpenChange={() => {}} />
      <Toasts />
    </>,
    {
      dashboard: { ...dashboard, chats: [ticket, ...(here ? [here] : [])] },
      handleRequest: async (request) => {
        if (new URL(request.url).pathname !== `/api/tickets/${ticket.key}/remove`) return undefined;

        if (request.method === 'GET') return Response.json({ runs, choice: offered });

        sent.push(await request.json());

        return Response.json({ ok: true, stayed });
      },
    },
  );

  return { ...view, sent };
};

test('a conversation with no runs offers no choice about them', async () => {
  await renderWebComponent(<RemoveTicket ticket={chat} isOpen onOpenChange={() => {}} />);

  expect(await screen.findByRole('heading', { name: 'Remove this chat?' })).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('runs that all finished go with the orchestrator unless the owner unticks them', async () => {
  const { user, sent } = await removeOrchestrator(
    orchestrator,
    runHere('handed-back'),
    [HERE_RUN, STUDIO_RUN],
    choice(
      'Remove its 2 runs too',
      'Note from this Mac and Note from Studio (on Studio) leave their lists as well. Their files, worktrees and branches stay on disk.',
      true,
    ),
  );

  const box = await screen.findByRole('checkbox', { name: 'Remove its 2 runs too' });

  expect(box).toHaveProperty('checked', true);
  expect(
    screen.getByText(
      'Note from this Mac and Note from Studio (on Studio) leave their lists as well. Their files, worktrees and branches stay on disk.',
    ),
  ).toBeTruthy();
  expect(screen.queryByText(OFF)).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() =>
    expect(sent).toEqual([{ runs: true, seen: ['chat-here', 'chat-split-studio'] }]),
  );
});

test('a run still working leaves the box off, and says ticking it stops that run', async () => {
  const { user, sent } = await removeOrchestrator(
    orchestrator,
    runHere('working'),
    [{ ...HERE_RUN, live: true }, STUDIO_RUN],
    choice(
      'Remove its 2 runs too',
      'Note from this Mac and Note from Studio (on Studio) leave their lists as well. Their files, worktrees and branches stay on disk. 1 run is still working and stops.',
      false,
    ),
  );

  expect(await screen.findByRole('checkbox', { name: 'Remove its 2 runs too' })).toHaveProperty(
    'checked',
    false,
  );
  expect(screen.getByText(/1 run is still working and stops\.$/)).toBeTruthy();
  expect(screen.getByText(OFF)).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() =>
    expect(sent).toEqual([{ runs: false, seen: ['chat-here', 'chat-split-studio'] }]),
  );
});

test('a run on another instance only is named with its instance, and staged work by its title', async () => {
  const staged: Ticket = {
    ...orchestrator,
    key: 'chat-f8ff6bcc-c6e6-4dec-bb4a-62068aa70fbd',
    kind: 'coding',
  };

  await removeOrchestrator(
    staged,
    undefined,
    [STUDIO_RUN],
    choice(
      'Remove its run too',
      'Note from Studio (on Studio) leaves its list as well. Its files, worktree and branch stay on disk.',
      true,
    ),
  );

  expect(
    await screen.findByRole('heading', { name: 'Remove “Split this into two conversations”?' }),
  ).toBeTruthy();
  expect(await screen.findByRole('checkbox', { name: 'Remove its run too' })).toBeTruthy();
  expect(
    screen.getByText(
      'Note from Studio (on Studio) leaves its list as well. Its files, worktree and branch stay on disk.',
    ),
  ).toBeTruthy();
});

test('a run an older instance only released is named in a toast', async () => {
  const older =
    'Studio needs updating to remove a run, so Note from Studio stays there as a conversation of its own.';

  const { user } = await removeOrchestrator(
    orchestrator,
    undefined,
    [STUDIO_RUN],
    choice(
      'Remove its run too',
      'Note from Studio (on Studio) leaves its list as well. Its files, worktree and branch stay on disk.',
      true,
    ),
    [older],
  );

  await screen.findByRole('checkbox', { name: 'Remove its run too' });
  await user.click(screen.getByRole('button', { name: 'Remove' }));

  expect(await screen.findByText(older)).toBeTruthy();
});
