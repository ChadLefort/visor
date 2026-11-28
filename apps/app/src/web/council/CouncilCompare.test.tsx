/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { CouncilRun } from '@visor/shared/council';
import type { Message } from '@visor/shared/types';
import { testQueryClient } from '@visor/testing/render.fixture';

import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { snapshotKey } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

const TICKET = 'chat-changes';

const message: Message = {
  id: 'report-1',
  role: 'user',
  source: 'agent',
  text: 'Both workers changed the guard.',
  council: { run: 'run-1', name: 'co-build' },
};

const run: CouncilRun = {
  id: 'run-1',
  council: 'co-build',
  request: 'harden the guard',
  mode: 'changes',
  phase: 'decide',
  startedAt: 0,
  reviews: [
    { number: 1, text: '### Worker 1\nKeeps the **refusal** short.' },
    { number: 2, text: 'Worker 2 misses a test.' },
  ],
  members: [
    {
      role: 'worker',
      number: 1,
      slot: 'w1',
      model: 'openai-codex/gpt-6-sol',
      state: 'done',
      diff: { added: 42, removed: 8, files: 3 },
    },
    {
      role: 'worker',
      number: 2,
      slot: 'w1',
      state: 'done',
      diff: { added: 0, removed: 0, files: 0 },
    },
    {
      role: 'worker',
      number: 3,
      slot: 'w2',
      state: 'failed',
      error: "Its dependencies didn't install.",
    },
    { role: 'reviewer', number: 1, slot: 'r1', state: 'done' },
    { role: 'reviewer', number: 2, slot: 'r1', state: 'done' },
  ],
};

const render = (
  shown: CouncilRun,
  handleRequest?: (request: Request) => Promise<Response | undefined>,
) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(snapshotKey(TICKET), {
    ticket: { branch: 'guard-fix' },
    council: { runs: [shown] },
  });

  return renderWebComponent(<MessageItem ticketKey={TICKET} message={message} />, {
    queryClient,
    ...(handleRequest ? { handleRequest } : {}),
  });
};

it('puts the workers side by side and the reviewers below, as Markdown', async () => {
  const { user } = await render(run);
  const table = screen.getByRole('table');

  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent),
  ).toEqual(['Worker', 'Worker 1', 'Worker 2', 'Worker 3']);
  expect(
    within(table)
      .getAllByText(/files?$/)
      .map((node) => node.textContent),
  ).toEqual(['+42 -8, 3 files', '+0 -0, 0 files']);
  expect(within(table).getByText("Its dependencies didn't install.")).toBeTruthy();
  expect(screen.getByText('refusal').tagName).toBe('STRONG');
  // No findings to tick on a council that made changes; the owner picks what lands instead.
  expect(screen.queryByRole('checkbox')).toBeNull();

  await user.click(screen.getByRole('tab', { name: 'Reviewer 2' }));

  expect(within(screen.getByRole('tabpanel')).getByText('Worker 2 misses a test.')).toBeTruthy();
});

it("applies the owner's pick: one worker that changed something, as it is", async () => {
  const sent: { path: string; body: unknown }[] = [];

  const { user } = await render(run, async (request) => {
    const path = new URL(request.url).pathname;

    if (!path.endsWith('/apply')) return undefined;

    sent.push({ path, body: await request.json() });

    return Response.json({
      runs: [{ ...run, decision: { choice: 'worker', worker: 1, state: 'running' } }],
    });
  });

  const group = screen.getByRole('radiogroup', { name: 'Apply to guard-fix' });

  expect(within(group).getByRole('radio', { name: "The reviewers' plan" })).toHaveProperty(
    'checked',
    true,
  );
  expect(screen.getByText('Manual waits here.')).toBeTruthy();

  await user.click(within(group).getByRole('radio', { name: 'One worker as it is' }));
  await user.click(screen.getByRole('button', { name: /Worker to apply/ }));

  // Only Worker 1 changed anything.
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'Worker 1',
  ]);

  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  await waitFor(() =>
    expect(sent).toEqual([
      {
        path: `/api/tickets/${TICKET}/council/runs/run-1/apply`,
        body: { choice: 'worker', worker: 1 },
      },
    ]),
  );
  expect(
    await screen.findByText("Worker 1's changes are being applied to guard-fix."),
  ).toBeTruthy();
});

it("says why a pick didn't land above the choices, and what landed once done", async () => {
  const error = "Worker 1's changes don't apply cleanly here: patch failed: a.ts:1.";

  await render({ ...run, decision: { choice: 'worker', worker: 1, state: 'failed', error } });

  expect(screen.getByText(error)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
});

it('says what landed once done, with nothing left to pick', async () => {
  await render({ ...run, phase: 'done', decision: { choice: 'plan', state: 'done' } });

  expect(screen.getByText("The reviewers' plan landed on guard-fix, uncommitted.")).toBeTruthy();
  expect(screen.queryByRole('radiogroup')).toBeNull();
});
