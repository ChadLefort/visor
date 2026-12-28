/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { COUNCIL_STALE, EditCouncilSchema } from '@visor/shared/agents/council';
import type { Council, CouncilProposal, EditCouncil } from '@visor/shared/agents/council';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC } from 'react';
import * as z from 'zod/mini';

import { modelCatalogKey, snapshotKey } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { CouncilCard } from './CouncilCard';

const TICKET = 'chat-review';
const KEY = snapshotKey(TICKET);

const proposal: CouncilProposal = {
  id: 'proposal-1',
  council: 'co-review',
  path: '/prompts/co/co-review.md',
  request: 'uncommitted',
  lineup: {
    mode: 'review',
    workers: [
      {
        id: 'w1',
        agent: 'Reviewer',
        model: { provider: 'openai-codex', modelId: 'gpt-6-sol', thinkingLevel: 'high' },
        count: 2,
        focus: 'Focus on correctness, security, API contracts, accessibility, and regression risk.',
      },
    ],
    reviewers: [{ id: 'r1', agent: 'Reviewer', count: 1 }],
    digest: true,
  },
  problems: [],
};

type Sent = { path: string; body: EditCouncil | { id: string } };

type Options = { initial?: CouncilProposal; stale?: boolean };

const backend = ({ initial = proposal, stale }: Options = {}) => {
  const sent: Sent[] = [];
  const store: { council: Council } = { council: { proposal: initial, runs: [] } };

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (path === `/api/tickets/${TICKET}/agent-definitions`) {
      return Response.json([{ name: 'Reviewer', description: 'Reviews code.', source: 'global' }]);
    }

    if (!path.startsWith(`/api/tickets/${TICKET}/council`)) return undefined;

    const body = (await request.json()) as Sent['body'];

    sent.push({ path, body });

    if (path.endsWith('/start') && stale) {
      store.council = { proposal: { ...initial, id: 'proposal-2', request: 'staged' }, runs: [] };

      return Response.json({ error: COUNCIL_STALE, code: 'stale' }, { status: 409 });
    }

    if (path.endsWith('/start') || path.endsWith('/dismiss')) store.council = { runs: [] };
    else if ('lineup' in body) {
      store.council = { proposal: { ...initial, ...z.parse(EditCouncilSchema, body) }, runs: [] };
    }

    return Response.json(store.council);
  };

  return { sent, store, handleRequest };
};

type Fake = ReturnType<typeof backend>;

const Card: FC<{ fake: Fake }> = ({ fake }) => {
  const shown = useQuery({
    queryKey: KEY,
    queryFn: () => ({ council: fake.store.council }),
    staleTime: Infinity,
  }).data;

  const current = shown?.council.proposal;

  return current ? <CouncilCard ticketKey={TICKET} proposal={current} /> : null;
};

const render = async (fake: Fake, queryClient = testQueryClient()) => {
  queryClient.setQueryData(KEY, { council: fake.store.council });

  return renderWebComponent(<Card fake={fake} />, {
    queryClient,
    handleRequest: fake.handleRequest,
  });
};

const request = () => screen.getByRole('textbox', { name: 'Request' });

it('shows the lineup, saves an edit, then Start sends what the owner sees', async () => {
  const fake = backend();
  const { user } = await render(fake);

  expect(screen.getByRole('heading', { name: 'Council: co-review' })).toBeTruthy();
  expect(screen.getByText('/prompts/co/co-review.md')).toBeTruthy();
  expect(screen.getByText('Review only')).toBeTruthy();

  const worker = screen.getByRole('group', { name: 'Worker 1' });

  expect(within(worker).getByRole('button', { name: /Reviewer/ })).toBeTruthy();
  expect(within(worker).getByRole('textbox', { name: 'Copies of Worker 1' })).toHaveProperty(
    'value',
    '2',
  );

  await user.clear(request());
  await user.type(request(), 'staged');
  await user.click(screen.getByRole('button', { name: 'Add a reviewer' }));
  await user.click(screen.getByRole('button', { name: 'Start 2 workers' }));

  await waitFor(() =>
    expect(fake.sent.map(({ path }) => path)).toEqual([
      `/api/tickets/${TICKET}/council`,
      `/api/tickets/${TICKET}/council/start`,
    ]),
  );

  for (const { body } of fake.sent) {
    expect(body).toMatchObject({ id: 'proposal-1', request: 'staged' });
    expect('lineup' in body && body.lineup.reviewers.map((slot) => slot.id)).toEqual(['r1', 'r2']);
  }
});

it('goes on showing what the owner typed once the trimmed text is saved', async () => {
  const fake = backend();
  const { user } = await render(fake);

  await user.clear(request());
  await user.type(request(), 'staged ');

  await waitFor(() => expect(fake.store.council.proposal?.request).toBe('staged'));
  await user.type(request(), 'only');

  expect(request()).toHaveProperty('value', 'staged only');
});

it('keeps Start off while a slot has a problem, and says what it is under that slot', async () => {
  const problem = "This instance can't use openai-codex/gpt-6-sol.";
  const fake = backend({ initial: { ...proposal, problems: [{ slot: 'w1', problem }] } });

  await render(fake);

  expect(screen.getByText(problem)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start 2 workers' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(
    within(screen.getByRole('group', { name: 'Worker 1' })).getByText('openai-codex/gpt-6-sol'),
  ).toBeTruthy();
});

it('never removes the last slot of a role, and holds an empty request back', async () => {
  const fake = backend();
  const { user } = await render(fake);

  expect(screen.getByRole('button', { name: 'Remove Reviewer 1' }).hasAttribute('disabled')).toBe(
    true,
  );

  await user.clear(request());

  expect((await screen.findByRole('alert')).textContent).toContain(
    'Say what the council works on.',
  );
  expect(screen.getByRole('button', { name: 'Start 2 workers' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(fake.sent).toEqual([]);
});

it('says the council changed and shows it afresh when Start finds it changed', async () => {
  const fake = backend({ stale: true });
  const { user } = await render(fake);

  await user.click(screen.getByRole('button', { name: 'Start 2 workers' }));

  expect((await screen.findByRole('alert')).textContent).toBe(
    'The council changed since you last looked at it. Look again, then press Start.',
  );
  await waitFor(() => expect(request()).toHaveProperty('value', 'staged'));
});

it('dismisses the proposal it shows', async () => {
  const fake = backend();
  const { user } = await render(fake);

  await user.click(screen.getByRole('button', { name: 'Dismiss' }));

  await waitFor(() =>
    expect(screen.queryByRole('heading', { name: 'Council: co-review' })).toBeNull(),
  );
  expect(fake.sent).toEqual([
    { path: `/api/tickets/${TICKET}/council/dismiss`, body: { id: 'proposal-1' } },
  ]);
});

it('names an Apply agent for a council that makes changes, or leaves it to a general helper', async () => {
  const fake = backend({
    initial: { ...proposal, lineup: { ...proposal.lineup, mode: 'changes' } },
  });

  const { user } = await render(fake);

  expect(screen.getByText('Makes changes')).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Apply' })).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Add an Apply agent' }));

  const apply = screen.getByRole('group', { name: 'Apply' });

  expect(within(apply).getByRole('button', { name: /General helper/ })).toBeTruthy();
  expect(within(apply).queryByRole('textbox', { name: /Copies/ })).toBeNull();

  await user.click(within(apply).getByRole('button', { name: 'Remove Apply' }));

  expect(screen.getByRole('button', { name: 'Add an Apply agent' })).toBeTruthy();
});

it('has no Apply agent for a council that only reviews', async () => {
  await render(backend());

  expect(screen.queryByRole('button', { name: 'Add an Apply agent' })).toBeNull();
});

it('offers the models this chat can run, not every one on this computer', async () => {
  const catalog = (provider: string, name: string) => ({
    models: [{ provider, id: name, name, contextWindow: 1000, thinkingLevels: ['high'] }],
    availability: 'available',
    workspace: { path: null, branch: null },
  });

  const queryClient = testQueryClient();
  const fake = backend();

  queryClient.setQueryData(modelCatalogKey('available'), catalog('antigravity', 'Gemini here'));
  queryClient.setQueryData(modelCatalogKey(TICKET), catalog('google', 'Gemini there'));

  const { user } = await render(fake, queryClient);

  await user.click(screen.getByRole('button', { name: /^Model for Reviewer 1/ }));

  expect(await screen.findByText('Gemini there')).toBeTruthy();
  expect(screen.queryByText('Gemini here')).toBeNull();
});

it('says what differs in a VM without holding Start back', async () => {
  const left = 'Worker on gemini-4-neon left out, because Antigravity isn’t available in VMs yet';
  const swapped = 'Gemini through your Google API key, in place of Antigravity';

  const fake = backend({
    initial: {
      ...proposal,
      notes: [{ note: left }, { note: left }, { slot: 'r1', note: swapped }],
    },
  });

  const errors = spyOn(console, 'error');
  const { user } = await render(fake);
  const reviewer = screen.getByRole('group', { name: 'Reviewer 1' }).closest('li');

  expect(screen.getAllByText(left)).toHaveLength(2);
  expect(errors.mock.calls.flat().join(' ')).not.toContain('same key');
  errors.mockRestore();
  expect(reviewer?.textContent).toContain(swapped);
  await user.click(screen.getByRole('button', { name: 'Start 2 workers' }));
  await waitFor(() => expect(fake.sent.some(({ path }) => path.endsWith('/start'))).toBe(true));
});
