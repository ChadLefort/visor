/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import { toastViews } from '@visor/ui/toast';

import { useDashboard } from '@/web/data/dashboard';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { CronCard } from './CronCard';

const NEXT = '2099-11-13T09:00:00.000Z';

const cron = (name: string, index: number): Cron => ({
  id: `cron-${index}`,
  name,
  prompt: 'Fixture prompt',
  timeZone: 'UTC',
  schedule: { kind: 'interval', every: 24, unit: 'hours' },
  enabled: true,
  nextRunAt: NEXT,
  summary: 'Every 24 hours',
  revision: 0,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  runs: [],
});

type Held = { label: string; settle: (outcome: 'ok' | 'fail') => void };

// The backend held open: each switch, and each dashboard read while `holdReads` is on, waits until
// the test answers it.
const heldBackend = () => {
  const crons = [cron('Morning notes', 0), cron('Inbox sweep', 1)];
  const held: Held[] = [];
  const state = { holdReads: false };

  const hold = (label: string) =>
    new Promise<'ok' | 'fail'>((settle) => {
      held.push({ label, settle });
    });

  const current = (): Dashboard => ({ ...dashboard, crons: structuredClone(crons) });

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/dashboard') {
      const answer = current();

      if (state.holdReads) await hold('read');

      return Response.json(answer);
    }

    const found = crons.find(({ id }) => pathname === `/api/crons/${id}/enabled`);

    if (found && request.method === 'POST') {
      const { enabled } = (await request.json()) as { enabled: boolean };

      if ((await hold(`${enabled ? 'on' : 'off'} ${found.name}`)) === 'fail')
        return Response.json({ error: 'The schedule could not be saved.' }, { status: 500 });

      found.enabled = enabled;

      if (enabled) found.nextRunAt = NEXT;
      else delete found.nextRunAt;

      return Response.json(found);
    }

    if (pathname.startsWith('/api/'))
      return Response.json({ error: 'Unexpected fixture request' }, { status: 404 });

    return undefined;
  };

  /** Waits for the backend to be asked `label`, then answers it. */
  const answer = async (label: string, outcome: 'ok' | 'fail' = 'ok') => {
    await waitFor(() => expect(held.map((entry) => entry.label)).toContain(label));

    const [entry] = held.splice(
      held.findIndex((item) => item.label === label),
      1,
    );

    entry?.settle(outcome);
  };

  return { handleRequest, current, crons, held, state, answer };
};

const Crons = () => (
  <ul>
    {(useDashboard().data?.crons ?? []).map((item) => (
      <CronCard key={item.id} cron={item} onEdit={() => {}} />
    ))}
  </ul>
);

const renderCrons = async () => {
  const backend = heldBackend();

  const view = await renderWebComponent(<Crons />, {
    dashboard: backend.current(),
    handleRequest: backend.handleRequest,
  });

  const card = (name: string) => {
    const heading = screen.getByRole('heading', { name });
    const element = heading.closest('li');

    if (!element) throw new Error(`The ${name} card is missing.`);

    return element;
  };

  const toggle = (name: string) =>
    within(card(name)).getByRole<HTMLInputElement>('switch', { name: `Run ${name} on schedule` });

  const on = (name: string) => toggle(name).checked;

  return { ...view, backend, card, toggle, on };
};

it('turns a cron off at once, before the backend answers, and says it is off', async () => {
  const f = await renderCrons();

  await f.user.click(f.toggle('Morning notes'));

  expect(f.on('Morning notes')).toBe(false);
  expect(f.toggle('Morning notes').disabled).toBe(false);
  expect(within(f.card('Morning notes')).getByText('Off')).toBeTruthy();
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['off Morning notes']);

  await f.backend.answer('off Morning notes');
  await waitFor(() => expect(f.backend.crons[0]?.enabled).toBe(false));
  expect(f.on('Morning notes')).toBe(false);
});

it('turns back only the cron the backend refused, naming it', async () => {
  const f = await renderCrons();

  await f.user.click(f.toggle('Morning notes'));
  await f.user.click(f.toggle('Inbox sweep'));
  expect(f.on('Morning notes')).toBe(false);
  expect(f.on('Inbox sweep')).toBe(false);

  await f.backend.answer('off Morning notes', 'fail');
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toEqual([
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't turn Morning notes off",
        detail: 'The schedule could not be saved.',
        action: expect.objectContaining({ label: 'Try again' }),
      }),
    ]),
  );
  expect(f.on('Morning notes')).toBe(true);
  expect(within(f.card('Morning notes')).getByText(/^Next /)).toBeTruthy();
  expect(f.on('Inbox sweep')).toBe(false);

  await f.backend.answer('off Inbox sweep');
  await waitFor(() => expect(f.backend.crons[1]?.enabled).toBe(false));
  expect(f.on('Inbox sweep')).toBe(false);
});

it('quick flips end on the last one, past a read that started before them', async () => {
  const f = await renderCrons();

  await f.user.click(f.toggle('Morning notes'));
  await f.user.click(f.toggle('Morning notes'));
  await f.user.click(f.toggle('Morning notes'));
  expect(f.on('Morning notes')).toBe(false);
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['off Morning notes']);

  // A read from before any change lands first, with the backend's old answer.
  f.backend.state.holdReads = true;
  void f.queryClient.refetchQueries({ queryKey: ['dashboard'] });
  await f.backend.answer('read');
  await waitFor(() => expect(f.queryClient.isFetching()).toBe(0));
  expect(f.on('Morning notes')).toBe(false);

  await f.backend.answer('off Morning notes');
  await f.backend.answer('on Morning notes');
  expect(f.on('Morning notes')).toBe(false);
  await f.backend.answer('off Morning notes');
  await f.backend.answer('read');

  await waitFor(() => expect(f.backend.held).toEqual([]));
  expect(f.backend.crons[0]?.enabled).toBe(false);
  expect(f.on('Morning notes')).toBe(false);
});
