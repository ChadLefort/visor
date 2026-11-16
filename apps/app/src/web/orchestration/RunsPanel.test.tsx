/** @jest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Run } from '@visor/shared/orchestration';
import type { Message } from '@visor/shared/types';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { RunReport } from './RunReport';
import { RunsPanel } from './RunsPanel';

const runs: Run[] = [
  {
    key: 'chat-tests',
    line: 'tests',
    title: 'Update the loader tests',
    state: 'waiting',
    waiting: 'question',
    stage: 'Implement',
  },
  {
    key: 'chat-fixtures',
    line: 'fixtures',
    title: 'Port the chamber fixtures',
    state: 'working',
    project: '/fixture/studio',
  },
  { key: 'chat-cache', line: 'cache', title: 'Remove the old cache', state: 'handed-back' },
];

const orchestrator = { key: 'chat-loader', repository: '/fixture/chambers' };

it('lists each run with its state and details, and stops one that still works', async () => {
  const stops: string[] = [];
  const onAddRun = mock(() => {});

  const { user, aria } = await renderWebComponent(
    <RunsPanel orchestrator={orchestrator} runs={runs} onAddRun={onAddRun} />,
    {
      handleRequest: (request) => {
        const path = new URL(request.url).pathname;

        if (!path.endsWith('/stop')) return undefined;

        stops.push(path);

        return Response.json({ split: { runs } });
      },
    },
  );

  expect(screen.getByRole('heading', { level: 3 }).textContent).toContain('Runs · 3 · 1 needs you');
  expect(
    screen.getByRole('link', { name: 'Update the loader tests, Implement · asks a question' }),
  ).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Port the chamber fixtures, studio' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Remove the old cache, Handed back' })).toBeTruthy();

  // A run that handed back has nothing left to stop.
  const handedBack = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Remove the old cache' }),
  });

  await handedBack.open();
  expect(handedBack.getOptions().map((option) => option.textContent)).toEqual(['Open']);
  await handedBack.close();

  const working = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Port the chamber fixtures' }),
  });

  await working.open();

  const stop = working.getOptions().find((option) => option.textContent === 'Stop');

  if (!stop) throw new Error('Stop is missing.');

  await user.click(stop);
  await waitFor(() => expect(stops).toEqual(['/api/tickets/chat-loader/runs/chat-fixtures/stop']));

  await user.click(screen.getByRole('button', { name: 'Add a run' }));
  expect(onAddRun).toHaveBeenCalledTimes(1);
});

it("draws a run's report under its title with the way to open it", async () => {
  const message: Message = {
    id: 'report-1',
    role: 'user',
    source: 'agent',
    agent: 'Update the loader tests',
    text: 'The snapshot tests break. Keep them?',
    run: {
      key: 'chat-tests',
      title: 'Update the loader tests',
      state: 'waiting',
      waiting: 'question',
    },
  };

  const { user, router } = await renderWebComponent(
    <RunReport message={message} run={message.run!} />,
  );

  const report = screen.getByText('The snapshot tests break. Keep them?').closest('.message');

  expect(
    report && within(report as HTMLElement).getByRole('img', { name: 'Asks a question' }),
  ).toBeTruthy();
  await user.click(screen.getByRole('link', { name: 'Open this run' }));
  await waitFor(() => expect(router.state.location.pathname).toEndWith('/chat-tests'));
});
