/** @vitest-environment happy-dom */
import { expect, it, mock } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Message } from '@visor/shared/chats/transcript';
import { inVm } from '@visor/shared/vms/in-vm';
import { chatRunWorkflows } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { testQueryClient } from '@visor/testing/render.fixture';

import { publicSplit } from '~/server/orchestration/documents';
import { snapshotKey } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { linkedView } from './instances-data.fixture';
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

const stored: Run[] = [
  {
    key: 'chat-api',
    line: 'api',
    title: 'Change the API',
    state: 'working',
    stage: 'Implement',
    stopsAfter: 'validate',
    project: '/fixture/chambers',
  },
  ...['web', 'docs'].map((part): Run => ({
    key: `chat-${part}`,
    line: part,
    title: `Change the ${part}`,
    state: 'handed-back',
    stage: 'Validate',
    stopsAfter: 'validate',
    stoppedAt: 'validate',
    branch: `loader-${part}`,
    project: '/fixture/chambers',
  })),
];

const chatSplit = publicSplit(
  { mode: 'chat', runs: stored },
  chatRunWorkflows(settingsFixture.settings),
);

const chatRuns = chatSplit?.runs ?? [];

const renderChatRuns = async () => {
  const sent: { path: string; body: unknown }[] = [];
  const queryClient = testQueryClient();

  queryClient.setQueryData(SETTINGS_KEY, settingsFixture);

  const view = await renderWebComponent(
    <RunsPanel
      orchestrator={orchestrator}
      runs={chatRuns}
      combinable={chatSplit?.combinable}
      onAddRun={() => {}}
    />,
    {
      queryClient,
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (!path.endsWith('/carry-on') && !path.endsWith('/combine')) return undefined;

        sent.push({ path, body: await request.json() });

        return Response.json({ split: { mode: 'chat', runs: chatRuns } });
      },
    },
  );

  return { ...view, sent };
};

it("lists a chat's runs with their workflow and where they stop, and carries one on", async () => {
  const { user, aria, sent } = await renderChatRuns();

  expect(
    screen.getByRole('link', {
      name: 'Change the API, Default · Implement · stops after Validate',
    }),
  ).toBeTruthy();
  expect(
    screen.getByRole('link', { name: 'Change the web, Default · stopped after Validate' }),
  ).toBeTruthy();

  const working = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Change the API' }),
  });

  await working.open();
  expect(working.getOptions().map((option) => option.textContent)).not.toContain('Carry on');
  await working.close();

  const stopped = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'More for Change the web' }),
  });

  await stopped.open();

  const carry = stopped.getOptions().find((option) => option.textContent === 'Carry on');

  if (!carry) throw new Error('Carry on is missing.');

  await user.click(carry);

  const dialog = await screen.findByRole('alertdialog', { name: 'Carry on Change the web' });

  expect(within(dialog).getByRole('button', { name: /Carry on to/ }).textContent).toContain(
    'Babysit',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Carry on' }));
  await waitFor(() =>
    expect(sent).toEqual([
      { path: '/api/tickets/chat-loader/runs/chat-web/carry-on', body: { stage: 'babysit' } },
    ]),
  );
});

it("combines a chat's runs that handed back branches in one project", async () => {
  const { user, sent } = await renderChatRuns();

  await user.click(screen.getByRole('button', { name: 'Combine into one stack' }));

  const dialog = await screen.findByRole('alertdialog', { name: 'Combine into one stack' });
  const boxes = within(dialog).getAllByRole('checkbox');

  expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true]);
  expect(within(dialog).getByRole('button', { name: /Stops after/ }).textContent).toContain(
    'Validate',
  );

  await user.click(within(dialog).getByRole('button', { name: 'Combine' }));
  await waitFor(() =>
    expect(sent).toEqual([
      {
        path: '/api/tickets/chat-loader/split/combine',
        body: { runs: ['chat-web', 'chat-docs'] },
      },
    ]),
  );
});

it("offers Carry on from a chat's report while its run stays handed back", async () => {
  const [, web] = chatRuns;

  if (!web) throw new Error('No run.');

  const queryClient = testQueryClient();

  const message: Message = {
    id: 'report-2',
    role: 'user',
    source: 'agent',
    agent: web.title,
    text: 'Stopped after Validate.',
    run: { key: web.key, title: web.title, state: 'handed-back' },
  };

  queryClient.setQueryData(SETTINGS_KEY, settingsFixture);
  queryClient.setQueryData(snapshotKey(orchestrator.key), {
    split: { mode: 'chat', runs: chatRuns },
  });

  const { user } = await renderWebComponent(
    <RunReport message={message} run={message.run!} ticketKey={orchestrator.key} />,
    { queryClient },
  );

  await user.click(screen.getByRole('link', { name: 'Carry on' }));
  expect(await screen.findByRole('alertdialog', { name: 'Carry on Change the web' })).toBeTruthy();
});

it("shows a run on another instance with that instance's badge, and its full name in the run's line", async () => {
  const studio = { url: 'https://studio.example.test', name: 'Studio' };

  const onStudio: Run = {
    ...runs[2],
    key: 'chat-on-studio',
    instance: { ...studio, key: 'chat-x' },
  };

  await renderWebComponent(
    <RunsPanel orchestrator={orchestrator} runs={[onStudio]} onAddRun={() => {}} />,
  );

  const link = screen.getByRole('link', { name: 'Remove the old cache, Studio · Handed back' });
  const row = link.closest('.run-panel-row');

  expect(row?.querySelector('.run-panel-detail')?.textContent).toBe('Studio · Handed back');
  expect(row?.querySelector('.instance-badge')?.nextElementSibling?.className).toBe(
    'run-panel-text',
  );
  expect(row?.querySelector('.instance-mark')).toBeNull();
});

it("opens a run in this machine's own VM here, by the VM's own chat", async () => {
  const inShop: Run = {
    ...runs[2],
    key: 'chat-in-shop',
    instance: { url: '/in-vm/fixture/shop', name: 'shop VM', key: 'chat-x' },
  };

  const { user, router } = await renderWebComponent(
    <RunsPanel orchestrator={orchestrator} runs={[inShop]} onAddRun={() => {}} />,
  );

  await user.click(
    screen.getByRole('link', { name: 'Remove the old cache, shop VM · Handed back' }),
  );
  await waitFor(() => expect(router.state.location.href).toContain('chat-x'));
});

it('neither names an instance nor offers to move a run in a VM, which is linked to nothing', async () => {
  const linked = testQueryClient();

  linked.setQueryData(['link'], linkedView);

  const { user } = await renderWebComponent(
    <RunsPanel
      orchestrator={{ ...orchestrator, workspace: inVm('/projects/chambers') }}
      runs={[runs[1]]}
      onAddRun={() => {}}
    />,
    { queryClient: linked },
  );

  expect(screen.getByRole('link', { name: /^Port the chamber fixtures/u }).textContent).not.toMatch(
    /MacBook/u,
  );
  await user.click(screen.getByRole('button', { name: 'More for Port the chamber fixtures' }));
  expect(await screen.findByRole('menuitem', { name: 'Stop' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Move to another instance' })).toBeNull();
});

it("names this instance on its own runs once it's linked to another, and nothing while it's alone", async () => {
  const linked = testQueryClient();

  linked.setQueryData(['link'], linkedView);

  const view = await renderWebComponent(
    <RunsPanel orchestrator={orchestrator} runs={[runs[2]]} onAddRun={() => {}} />,
    { queryClient: linked },
  );

  const link = await screen.findByRole('link', {
    name: 'Remove the old cache, MacBook · Handed back',
  });

  const row = link.closest('.run-panel-row');

  expect(row?.querySelector('.instance-badge')?.nextElementSibling?.className).toBe(
    'run-panel-text',
  );

  view.unmount();

  const alone = testQueryClient();

  alone.setQueryData(['link'], { linked: false });
  await renderWebComponent(
    <RunsPanel orchestrator={orchestrator} runs={[runs[2]]} onAddRun={() => {}} />,
    { queryClient: alone },
  );

  const single = screen.getByRole('link', { name: 'Remove the old cache, Handed back' });

  expect(single.closest('.run-panel-row')?.querySelector('.instance-badge')).toBeNull();
});
