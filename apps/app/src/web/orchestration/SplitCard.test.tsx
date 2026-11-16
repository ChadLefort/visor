/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { Split, SplitLine } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';

import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { SplitCard } from './SplitCard';

const orchestrator: Ticket = { ...generalTicket, kind: 'chat', key: 'chat-loader', lane: 'split' };

const line = (id: string, title: string): SplitLine => ({
  id,
  title,
  brief: `${title}, and only that.`,
});

const proposal: Split = {
  proposal: {
    lines: [
      line('modules', 'Split the loader into modules'),
      line('tests', 'Update the loader tests'),
    ],
  },
  runs: [],
};

type Sent = { path: string; body?: unknown };

// The split routes, refusing an edit with `refuse`; whatever else the card reads isn't here.
const backend = (refuse?: string) => {
  const sent: Sent[] = [];

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (!path.startsWith('/api/tickets/chat-loader/split'))
      return Response.json({ error: 'Not here.' }, { status: 404 });

    const body = path.endsWith('/split') ? await request.json() : undefined;

    sent.push({ path, body });

    if (refuse && body) return Response.json({ error: refuse }, { status: 400 });

    return Response.json({ split: { ...proposal, ...(body as object) } });
  };

  return { sent, handleRequest };
};

const titles = (sent: Sent[]) =>
  sent.flatMap(({ body }) =>
    body && typeof body === 'object' && 'lines' in body && Array.isArray(body.lines)
      ? [body.lines.map((item: SplitLine) => item.title)]
      : [],
  );

it('counts the conversations it starts, saves an edit, and saves a pending edit before Start', async () => {
  const fake = backend();

  const { user } = await renderWebComponent(
    <SplitCard orchestrator={orchestrator} split={proposal} />,
    fake,
  );

  expect(screen.getByText('Or reply to change the split')).toBeTruthy();

  const title = screen.getByRole('textbox', { name: 'Part 2 title' });

  await user.clear(title);
  await user.type(title, 'Rewrite the loader tests');
  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  await waitFor(() =>
    expect(fake.sent.map(({ path }) => path)).toEqual([
      '/api/tickets/chat-loader/split',
      '/api/tickets/chat-loader/split/start',
    ]),
  );
  expect(titles(fake.sent)).toEqual([
    ['Split the loader into modules', 'Rewrite the loader tests'],
  ]);
});

it('adds a part with a title and a brief, and never removes the last one', async () => {
  const fake = backend();
  const one: Split = { proposal: { lines: [line('modules', 'Split the loader')] }, runs: [] };

  const { user } = await renderWebComponent(
    <SplitCard orchestrator={orchestrator} split={one} />,
    fake,
  );

  expect(
    screen.getByRole('button', { name: 'Remove Split the loader' }).hasAttribute('disabled'),
  ).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Add a part' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Title of the new part' }),
    'Port the fixtures',
  );
  await user.type(
    screen.getByRole('textbox', { name: 'Brief for the new part' }),
    'Move them over.',
  );
  await user.click(screen.getByRole('button', { name: 'Add' }));

  expect(screen.getByRole('button', { name: 'Start 2 conversations' })).toBeTruthy();
  await waitFor(() =>
    expect(titles(fake.sent)).toEqual([['Split the loader', 'Port the fixtures']]),
  );
});

it('keeps the refusal in place and starts nothing when the edit is refused', async () => {
  const fake = backend("/fixture/elsewhere is not one of the owner's projects.");

  const { user } = await renderWebComponent(
    <SplitCard orchestrator={orchestrator} split={proposal} />,
    fake,
  );

  await user.type(screen.getByRole('textbox', { name: 'Part 1 title' }), ' now');
  await user.click(screen.getByRole('button', { name: 'Start 2 conversations' }));

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).toContain("is not one of the owner's projects.");
  expect(fake.sent.map(({ path }) => path)).toEqual(['/api/tickets/chat-loader/split']);
});

it('offers the new runs of a split under way as more', async () => {
  const more: Split = {
    ...proposal,
    runs: [{ key: 'chat-cache', line: 'cache', title: 'Remove the old cache', state: 'working' }],
  };

  await renderWebComponent(<SplitCard orchestrator={orchestrator} split={more} />, backend());

  expect(screen.getByRole('button', { name: 'Start 2 more' })).toBeTruthy();
});
