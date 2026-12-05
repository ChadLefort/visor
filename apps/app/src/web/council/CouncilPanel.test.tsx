/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { CouncilRun } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';

import { ConversationProgress } from '~/web/conversation/ConversationProgress';
import { renderWebComponent } from '~/web/testing/render.fixture';

const TICKET = 'chat-review';

const run: CouncilRun = {
  id: 'run-1',
  council: 'co-review',
  request: 'uncommitted',
  mode: 'review',
  phase: 'workers',
  startedAt: 0,
  reviews: [],
  members: [
    {
      agent: '41',
      role: 'worker',
      number: 1,
      slot: 'w1',
      model: 'openai-codex/gpt-6-sol',
      thinking: 'high',
      state: 'done',
      turns: 6,
      tools: 12,
      tokens: 18_200,
      startedAt: 0,
      endedAt: 95_000,
    },
    {
      role: 'worker',
      number: 2,
      slot: 'w1',
      state: 'failed',
      error: 'It ended without an answer.',
    },
    { role: 'reviewer', number: 1, slot: 'r1', state: 'waiting' },
  ],
};

const agent = (id: string, change: Partial<StageAgentProgress>): StageAgentProgress => ({
  id,
  role: 'reviewer',
  agentName: 'Reviewer',
  assignment: 'Review the branch',
  status: 'reported',
  statusLabel: 'Result ready',
  ...change,
});

const agents = [agent('41', { council: 'run-1' }), agent('7', { assignment: 'Check the docs' })];

const render = (shown: CouncilRun, handleRequest?: (request: Request) => Response | undefined) =>
  renderWebComponent(
    <ConversationProgress ticketKey={TICKET} todos={[]} agents={agents} council={shown} />,
    { handleRequest },
  );

it('shows each phase with its count and each member with its state and how far it got', async () => {
  await render(run);

  expect(screen.getByRole('button', { name: /Council: co-review/ })).toBeTruthy();

  const workers = screen.getByRole('region', { name: 'Workers' });

  expect(within(workers).getByRole('heading').textContent).toBe('Workers · 2 of 2 done');
  expect(within(workers).getByText('6 turns · 12 tools · 18.2K tokens · 1m 35s')).toBeTruthy();
  expect(within(workers).getByText('It ended without an answer.')).toBeTruthy();
  expect(within(workers).getByRole('img', { name: 'Failed' })).toBeTruthy();

  const reviewers = screen.getByRole('region', { name: 'Reviewers' });

  expect(within(reviewers).getByRole('heading').textContent).toBe(
    'Reviewers · wait for the workers',
  );
  expect(screen.queryByRole('region', { name: 'Apply' })).toBeNull();
});

it('keeps council members out of the agents, which list only the rest', async () => {
  const { user } = await render(run);

  await user.click(screen.getByRole('button', { name: /^Agents/ }));

  expect(
    screen.getByRole('button', { name: /Open Reviewer: Result ready. Check the docs/ }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Review the branch/ })).toBeNull();
});

it('opens a started member, and stops the council while it works', async () => {
  const stops: string[] = [];

  const { user } = await render(run, (request) => {
    const path = new URL(request.url).pathname;

    if (!path.endsWith('/stop')) return undefined;

    stops.push(path);

    return Response.json({ runs: [{ ...run, phase: 'stopped' }] });
  });

  await user.click(screen.getByRole('button', { name: 'Open Worker 1: Done' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  await user.keyboard('{Escape}');

  await user.click(screen.getByRole('button', { name: 'More for the co-review council' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Stop council' }));

  await waitFor(() => expect(stops).toEqual([`/api/tickets/${TICKET}/council/runs/run-1/stop`]));
});

it('has nothing to stop once the council is done', async () => {
  await render({ ...run, phase: 'done' });

  expect(screen.getByRole('button', { name: /Council: co-review · done/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'More for the co-review council' })).toBeNull();
});

it('shows what each worker of a council that makes changes changed, and Apply while it works', async () => {
  await render({
    ...run,
    mode: 'changes',
    phase: 'apply',
    members: [
      {
        role: 'worker',
        number: 1,
        slot: 'w1',
        state: 'done',
        diff: { added: 42, removed: 8, files: 3 },
      },
      {
        role: 'worker',
        number: 2,
        slot: 'w1',
        state: 'done',
        diff: { added: 1, removed: 0, files: 1 },
      },
      { role: 'reviewer', number: 1, slot: 'r1', state: 'done' },
      { role: 'apply', number: 1, slot: 'apply', state: 'running', startedAt: 0 },
    ],
  });

  const workers = screen.getByRole('region', { name: 'Workers' });

  expect(within(workers).getByText('+42').className).toBe('council-diff-added');
  expect(within(workers).getByText('-8').className).toBe('council-diff-removed');
  expect(
    within(workers)
      .getAllByText(/files?$/)
      .map((node) => node.textContent),
  ).toEqual(['+42 -8, 3 files', '+1 -0, 1 file']);

  const apply = screen.getByRole('region', { name: 'Apply' });

  expect(within(apply).getByRole('heading').textContent).toBe('Apply · 0 of 1 done');
  expect(within(apply).getByRole('img', { name: 'Working' })).toBeTruthy();
});
