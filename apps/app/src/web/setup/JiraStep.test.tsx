/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { createDemoJira } from '~/demo/jira/jira';
import { SESSION_KEY } from '~/web/data/query-keys';
import { jiraBackend } from '~/web/jira/jira-backend.fixture';
import { SETTINGS_KEY } from '~/web/settings/data';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { SetupPage } from './SetupPage';

const owner = { id: 'fixture', name: 'Fixture', username: 'fixture' };

const open = async (backend = jiraBackend({ jiraBoard: DEFAULT_JIRA_BOARD, setupRerun: true })) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  queryClient.setQueryData(SESSION_KEY, { authenticated: true, requiresAuth: true, owner });
  queryClient.setQueryData(SETTINGS_KEY, await backend.settings.snapshot());

  const view = await renderWebComponent(<SetupPage />, {
    dashboard: null,
    queryClient,
    handleRequest: backend.handleRequest,
  });

  const title = () => document.querySelector('#setup-title')?.textContent;
  const next = () => view.user.click(screen.getByRole('button', { name: 'Continue' }));

  await view.user.click(await screen.findByRole('button', { name: /Jira/ }));
  await waitFor(() => expect(title()).toBe('Connect Jira'));

  return { ...view, ...backend, title, next };
};

const current = () => document.querySelector('.setup-jira-parts [aria-current]')?.textContent;

const keys = () =>
  [...document.querySelectorAll('.jira-key-projects .jira-key')].map((key) => key.textContent);

const INTAKE = /Start assigned Jira tickets automatically/;

const card = (status: string) =>
  [...document.querySelectorAll<HTMLElement>('.jira-status-card')].find(
    (each) => each.querySelector('.jira-status-name')?.textContent === status,
  );

const laneOf = (status: string) =>
  card(status)?.closest('.jira-map-lane')?.getAttribute('data-stage');

const moveTo = async (setup: Awaited<ReturnType<typeof open>>, status: string, stage: RegExp) => {
  await setup.user.click(screen.getByRole('button', { name: `Move ${status}` }));
  await setup.user.click(await screen.findByRole('menuitemradio', { name: stage }));
};

test('connects, picks a board, reviews the guessed mapping and saves it', async () => {
  const setup = await open();

  await screen.findByText('Connected to Jira');
  await setup.next();
  await waitFor(() => expect(current()).toBe('2Board'));
  expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true);

  await setup.user.click(await screen.findByRole('radio', { name: /Gel Kanban/ }));
  await setup.next();
  await waitFor(() => expect(current()).toBe('3Mapping'));
  expect(setup.calls).toContain('POST /api/jira/boards/3/default');

  expect(laneOf('Selected for Development')).toBe('new');
  expect(card('Selected for Development')?.textContent).not.toContain('not sure');
  await moveTo(setup, 'Selected for Development', /^Building/);
  await waitFor(() => expect(laneOf('Selected for Development')).toBe('building'));

  await setup.next();
  await waitFor(() => expect(current()).toBe('4Projects'));
  expect(keys()).toEqual(['GEL']);
  expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(false);

  await setup.next();
  await waitFor(() => expect(current()).toBe('5Ready'));
  expect(document.querySelector('.setup-jira-ready')?.textContent).toContain(
    'Your assigned tickets in Selected for Development or In Progress wait in the sidebar, ready to start',
  );
  expect(document.querySelector('.setup-jira-ready')?.textContent).toContain(
    'GEL keys in branches and pull request titles link their tickets',
  );

  const intake = screen.getByRole<HTMLInputElement>('switch', { name: INTAKE });

  expect(intake.checked).toBe(false);
  expect(intake.closest('label')?.textContent).toContain(
    'New tickets assigned to you in Selected for Development or In Progress start on their own',
  );
  await setup.user.click(intake);

  await setup.next();
  await waitFor(() => expect(setup.title()).toBe('Install skills'));

  const saved = (await setup.settings.snapshot()).settings;

  expect(saved.jiraBoard.name).toBe('Gel Kanban');
  expect(saved.jiraBoard.stages['10021']).toBe('building');
  expect(saved.jiraEnabled).toBe(true);
});

test('without a Building column, Ready offers no automatic start', async () => {
  const setup = await open();

  await setup.next();
  await setup.user.click(await screen.findByRole('radio', { name: /Gel Kanban/ }));
  await setup.next();
  await waitFor(() => expect(current()).toBe('3Mapping'));
  await moveTo(setup, 'In Progress', /^In review/);
  await waitFor(() => expect(laneOf('In Progress')).toBe('review'));
  await setup.next();
  await setup.next();
  await waitFor(() => expect(current()).toBe('5Ready'));

  expect(document.querySelector('.setup-jira-ready')?.textContent).toContain(
    'No column is Building yet',
  );
  expect(screen.queryByRole('switch', { name: INTAKE })).toBeNull();

  await setup.next();
  await waitFor(() => expect(setup.title()).toBe('Install skills'));
  expect((await setup.settings.snapshot()).settings.jiraEnabled).toBe(false);
});

test('a guess from the Jira category alone is flagged not sure', async () => {
  const setup = await open();

  await setup.next();
  await setup.user.click(await screen.findByRole('radio', { name: /TEST Bug triage/ }));
  await setup.next();
  await waitFor(() => expect(current()).toBe('3Mapping'));

  expect(laneOf('Triage')).toBe('new');
  expect(card('Triage')?.textContent).toContain('not sure');
  expect(card('In Progress')?.textContent).not.toContain('not sure');
});

const notConnected = () =>
  jiraBackend({ jiraBoard: DEFAULT_JIRA_BOARD, setupRerun: true }, createDemoJira().rest, null);

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

test('without a connection, Jira can be skipped', async () => {
  const setup = await open(notConnected());

  await screen.findByLabelText('Jira address');
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  await setup.user.click(screen.getByRole('button', { name: 'Skip Jira' }));
  await waitFor(() => expect(setup.title()).toBe('Install skills'));
  expect(setup.calls.some((call) => call.includes('/boards/'))).toBe(false);
});

test('an API token connects Jira, and the boards come next', async () => {
  const setup = await open(notConnected());

  await screen.findByLabelText('Jira address');
  expect(field('Jira address').value).toBe('jira.aperture.example');
  expect(field('Email').value).toBe('chell@aperture.example');
  expect(field('API token').type).toBe('password');

  const connect = screen.getByRole('button', { name: 'Connect' });

  expect(connect.hasAttribute('disabled')).toBe(true);
  await setup.user.type(field('API token'), 'fixture-token');
  await setup.user.click(connect);
  await screen.findByText('Connected to Jira');
  expect(screen.queryByLabelText('API token')).toBeNull();
  await setup.next();
  await waitFor(() => expect(current()).toBe('2Board'));
  await screen.findByRole('radio', { name: /Gel Kanban/ });
});

test('a login Jira refuses says why and keeps what was typed', async () => {
  const backend = notConnected();
  const error = 'jira.aperture.example didn’t accept that email and API token.';

  const handleRequest = async (request: Request) =>
    request.method === 'POST' && new URL(request.url).pathname === '/api/jira/connection'
      ? Response.json({ error }, { status: 400 })
      : backend.handleRequest(request);

  const setup = await open({ ...backend, handleRequest });

  await screen.findByLabelText('Jira address');
  await setup.user.type(field('API token'), 'wrong-token');
  await setup.user.click(screen.getByRole('button', { name: 'Connect' }));
  await screen.findByText(error);
  expect(field('API token').value).toBe('wrong-token');
});

test('a Jira with no boards says so on the Board part', async () => {
  const backend = jiraBackend({ jiraBoard: DEFAULT_JIRA_BOARD, setupRerun: true });

  const handleRequest = async (request: Request) =>
    new URL(request.url).pathname === '/api/jira/boards'
      ? Response.json({ boards: [], complete: true, readAt: new Date(0).toISOString() })
      : backend.handleRequest(request);

  const setup = await open({ ...backend, handleRequest });

  await screen.findByText('Connected to Jira');
  await setup.next();
  await screen.findByText(/Jira has no boards you can see/);
});

test('Back to Board, then Continue, keeps the edited mapping and its not sure flags', async () => {
  const setup = await open();

  await setup.next();
  await setup.user.click(await screen.findByRole('radio', { name: /TEST Bug triage/ }));
  await setup.next();
  await waitFor(() => expect(current()).toBe('3Mapping'));

  await moveTo(setup, 'In Progress', /^In review/);
  await waitFor(() => expect(laneOf('In Progress')).toBe('review'));
  await setup.user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(current()).toBe('2Board'));
  await setup.next();
  await waitFor(() => expect(current()).toBe('3Mapping'));

  expect(laneOf('In Progress')).toBe('review');
  expect(card('Triage')?.textContent).toContain('not sure');
  expect(setup.calls.filter((call) => call.endsWith('/default'))).toHaveLength(1);
});
