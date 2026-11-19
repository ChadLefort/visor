/** @vitest-environment happy-dom */
import { beforeEach, expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';

import { SETTINGS_KEY } from '@/web/settings/data';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { boardChoice } from './board-choice';
import { BoardPicker } from './BoardPicker';
import { jiraBackend } from './jira-backend.fixture';

beforeEach(() => boardChoice.clear());

const open = async (backend = jiraBackend()) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  queryClient.setQueryData(SETTINGS_KEY, await backend.settings.snapshot());

  const view = await renderWebComponent(<BoardPicker />, {
    queryClient,
    handleRequest: backend.handleRequest,
  });

  const chip = () => screen.getByRole('button', { name: /^Board: / });

  const openList = async () => {
    await view.user.click(chip());

    return screen.findByRole('grid', { name: 'Boards' });
  };

  return { ...view, ...backend, chip, openList };
};

const sections = (list: HTMLElement) =>
  [...list.querySelectorAll('.jira-board-group')].map((group) => group.textContent);

const rows = (list: HTMLElement) =>
  [...list.querySelectorAll('.jira-board-row')].map((row) => row.getAttribute('aria-label'));

test('lists recent boards first, then every board under its Jira project', async () => {
  const picker = await open();

  expect(picker.chip().textContent).toBe('TEST Sprint board');

  const list = await picker.openList();

  await waitFor(() =>
    expect(sections(list)).toEqual([
      'Recent',
      'Test ChambersTEST',
      'Repulsion GelGEL',
      'Core SystemsCORE',
    ]),
  );
  expect(rows(list)).toEqual([
    'TEST Sprint board, current board, default',
    'TEST Sprint board, current board, default',
    'TEST Bug triage',
    'Gel Kanban',
    'Gel release train',
    'Core Ops',
  ]);
  expect(within(list).getAllByText('Default')).toHaveLength(2);
  expect(within(list).getAllByText('TEST · Scrum')).toHaveLength(1);
});

test('search narrows the boards and leaves Recent out', async () => {
  const picker = await open();
  const list = await picker.openList();

  await waitFor(() => expect(rows(list)).toHaveLength(6));
  await picker.user.type(screen.getByRole('searchbox', { name: 'Find a board' }), 'gel');
  await waitFor(() => expect(rows(list)).toEqual(['Gel Kanban', 'Gel release train']));
  expect(sections(list)).toEqual(['Repulsion GelGEL']);

  await picker.user.clear(screen.getByRole('searchbox', { name: 'Find a board' }));
  await picker.user.type(screen.getByRole('searchbox', { name: 'Find a board' }), 'nothing');
  await screen.findByText('No boards match “nothing”.');
});

test('picking a board opens it, follows it on this device and remembers it', async () => {
  const picker = await open();
  const list = await picker.openList();

  await picker.user.click(await within(list).findByText('Gel Kanban'));
  await waitFor(() => expect(picker.chip().textContent).toBe('Gel Kanban'));
  expect(picker.calls).toContain('POST /api/jira/boards/3/open');
  expect(screen.queryByRole('grid', { name: 'Boards' })).toBeNull();
  expect(boardChoice.getState()).toEqual({ current: 3, recent: [3], backlogs: [] });
  expect(JSON.parse(localStorage.getItem('visor:jira:board') ?? '{}')).toMatchObject({
    state: { current: 3, recent: [3] },
  });

  // Another device, with nothing picked, still opens the default.
  boardChoice.clear();
  await waitFor(() => expect(picker.chip().textContent).toBe('TEST Sprint board'));
});

test('Set as default makes the row the default without opening it', async () => {
  const picker = await open();
  const list = await picker.openList();
  const button = await within(list).findByRole('button', { name: 'Set Core Ops as default' });

  await picker.user.click(button);
  await waitFor(() => expect(picker.calls).toContain('POST /api/jira/boards/5/default'));
  await waitFor(async () =>
    expect((await picker.settings.snapshot()).settings.jiraBoard.name).toBe('Core Ops'),
  );
  // This device keeps no pick of its own, so it follows the new default.
  await waitFor(() => expect(picker.chip().textContent).toBe('Core Ops'));
  expect(boardChoice.getState().current).toBeNull();
});

test('a pick Jira refuses says why and keeps the list open', async () => {
  const backend = jiraBackend();

  const handleRequest = async (request: Request) =>
    new URL(request.url).pathname === '/api/jira/boards/4/open'
      ? Response.json({ error: "Visor can't map that board's columns." }, { status: 502 })
      : backend.handleRequest(request);

  const picker = await open({ ...backend, handleRequest });
  const list = await picker.openList();

  await picker.user.click(await within(list).findByText('Gel release train'));
  await screen.findByText("Visor can't map that board's columns.");
  expect(screen.getByRole('grid', { name: 'Boards' })).toBeDefined();
  expect(boardChoice.getState().current).toBeNull();
});

const listing = (
  backend: ReturnType<typeof jiraBackend>,
  boards: unknown[],
  complete: boolean,
) => ({
  ...backend,
  handleRequest: async (request: Request) =>
    new URL(request.url).pathname === '/api/jira/boards'
      ? Response.json({ boards, complete, readAt: new Date(0).toISOString() })
      : backend.handleRequest(request),
});

test('a Jira with no boards says so, rather than that nothing matches', async () => {
  const picker = await open(listing(jiraBackend(), [], true));

  // No Boards grid renders, so wait on the note rather than the list.
  await picker.user.click(picker.chip());
  await screen.findByText(/Jira has no boards you can see/);
  expect(screen.queryByRole('grid', { name: 'Boards' })).toBeNull();
  expect(screen.queryByText(/No boards match/)).toBeNull();
});

test('past the boards one read lists, finding a board asks Jira', async () => {
  const first = {
    id: 1,
    name: 'TEST Sprint board',
    type: 'scrum',
    project: { key: 'TEST', name: 'Test Chambers' },
  };

  const picker = await open(listing(jiraBackend(), [first], false));

  await picker.openList();
  await picker.user.type(screen.getByRole('searchbox', { name: 'Find a board' }), 'core');
  // The list leaves while Jira answers, so read it fresh.
  await waitFor(() =>
    expect(rows(screen.getByRole('grid', { name: 'Boards' }))).toEqual(['Core Ops']),
  );
  expect(picker.calls).toContain('GET /api/jira/boards/search');
});
