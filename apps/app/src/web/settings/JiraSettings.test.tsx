/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { JiraBoard } from '@visor/shared/jira-panel';
import { toastViews } from '@visor/ui/toast';

import { DEMO_JIRA_SITE } from '~/demo/integrations';
import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { jiraBackend } from '~/web/jira/jira-backend.fixture';

import { renderSettings } from './settings-page.fixture';

const open = async (board: JiraBoard = DEMO_JIRA_BOARD) => {
  const backend = jiraBackend({ jiraBoard: board });
  const page = await renderSettings('/settings/jira', backend.handleRequest);

  await screen.findByText('Workflow for TEST Sprint board');

  return { ...page, ...backend };
};

const lane = (place: string) => {
  const found = document.querySelector<HTMLElement>(`.jira-map-lane[data-stage="${place}"]`);

  if (!found) throw new Error(`No lane for ${place}.`);

  return found;
};

const cardsIn = (place: string) =>
  [...lane(place).querySelectorAll('.jira-status-name')].map((name) => name.textContent);

// Moves a status from its "…" menu, the way to move one without dragging.
const moveTo = async (page: Awaited<ReturnType<typeof open>>, status: string, stage: RegExp) => {
  await page.user.click(screen.getByRole('button', { name: `Move ${status}` }));
  await page.user.click(await screen.findByRole('menuitemradio', { name: stage }));
};

it('shows the connection, the default board and the project keys Visor links', async () => {
  await open();

  const connection = await screen.findByText('Connected');

  expect(connection.closest('dl')?.textContent).toContain(new URL(DEMO_JIRA_SITE).host);
  await waitFor(() =>
    expect(
      document.querySelector('[data-setting-id="jira.defaultBoard"] button')?.textContent,
    ).toContain('TEST Sprint board'),
  );
  expect([...document.querySelectorAll('.jira-key')].map((key) => key.textContent)).toEqual([
    'TEST',
    'GEL',
    'CORE',
  ]);
});

it('gives each board its project key as a separate detail that never truncates', async () => {
  const page = await open();

  const trigger = () =>
    document.querySelector<HTMLElement>('[data-setting-id="jira.defaultBoard"] .select-trigger');

  await waitFor(() => expect(trigger()?.textContent).toContain('TEST Sprint board'));

  const value = trigger()?.querySelector('.react-aria-SelectValue');

  expect(value?.querySelector('.option-label')?.textContent).toBe('TEST Sprint board');
  expect(value?.querySelector('.option-detail')?.textContent).toBe('TEST');

  const button = trigger();

  if (button) await page.user.click(button);

  const option = await screen.findByRole('option', { name: /TEST Sprint board/ });

  expect([...option.children].map((part) => [part.className, part.textContent])).toEqual([
    ['option-label', 'TEST Sprint board'],
    ['option-detail', 'TEST'],
  ]);
});

it('puts each status in its stage’s lane, and moves one from its Move to menu', async () => {
  const page = await open();

  expect(cardsIn('new')).toEqual(['Solutioning', 'To Do']);
  // QA's statuses sit in two lanes, so each names its column.
  expect(lane('testing').textContent).toContain('In QAQA');
  expect(cardsIn('approved')).toEqual(['QA Passed']);
  expect(cardsIn('ignore')).toEqual(['Done', "Won't Do"]);
  expect(lane('building').textContent).toContain('The agent starts work here');

  await moveTo(page, 'Ready to Release', /^Done/);
  await waitFor(() => expect(cardsIn('done')).toEqual(['Ready to Release']));
  expect(cardsIn('merged')).toEqual([]);
  await waitFor(() => expect(document.body.textContent).toContain('Unsaved: Jira workflow'));
  await page.clickText('.settings-save button', 'Save changes');
  await waitFor(async () =>
    expect((await page.settings.snapshot()).settings.jiraBoard.stages['10005']).toBe('done'),
  );
});

it('marks Done and Stopped optional, reading Not used while nothing is in them', async () => {
  const page = await open();

  for (const place of ['done', 'stopped']) {
    expect(lane(place).querySelector('.jira-optional')?.textContent).toBe('Optional');
    expect(lane(place).hasAttribute('data-unused')).toBe(true);
    expect(lane(place).querySelector('.jira-map-lane-empty')?.textContent).toBe('Not used');
  }

  // A needed lane with nothing in it says so plainly.
  expect(lane('building').querySelector('.jira-optional')).toBeNull();

  await moveTo(page, "Won't Do", /^Stopped/);
  await waitFor(() => expect(cardsIn('stopped')).toEqual(["Won't Do"]));
  expect(lane('stopped').hasAttribute('data-unused')).toBe(false);
  expect(lane('stopped').querySelector('.jira-map-lane-empty')).toBeNull();
  expect(lane('done').querySelector('.jira-map-lane-empty')?.textContent).toBe('Not used');
});

it('puts a new status in Not mapped and flags a stage left without one', async () => {
  const columns = DEMO_JIRA_BOARD.columns.filter(({ name }) => name !== 'QA');

  const board: JiraBoard = {
    ...DEMO_JIRA_BOARD,
    columns: [
      ...columns.slice(0, 3),
      { name: 'Design Review', statuses: [{ id: '10050', name: 'Design Review' }] },
      ...columns.slice(3),
    ],
  };

  const page = await open(board);
  const tray = () => document.querySelector<HTMLElement>('.jira-tray');

  expect(screen.getByText(/TEST Sprint board has a new column, Design Review/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'Map it' }).getAttribute('href')).toBe('#jira-workflow');
  expect(tray()?.textContent).toContain('Not mapped');
  expect(tray()?.textContent).toContain('Design Review');
  expect(
    screen.getByText(/Design Review is new. Visor won't act on it until you map it./),
  ).toBeDefined();
  expect(screen.getByText(/Testing has no status since its column left the board/)).toBeDefined();
  expect(lane('testing').hasAttribute('data-warn')).toBe(true);
  expect(lane('testing').querySelector('.jira-map-lane-empty')?.textContent).toBe('Needs a status');
  // QA passed lost its status too, but Done was never used, so only the lost ones are flagged.
  expect(lane('approved').hasAttribute('data-warn')).toBe(true);
  expect(lane('done').hasAttribute('data-warn')).toBe(false);

  await moveTo(page, 'Design Review', /^Testing/);
  await waitFor(() => expect(tray()).toBeNull());
  expect(cardsIn('testing')).toEqual(['Design Review']);
  expect(lane('testing').hasAttribute('data-warn')).toBe(false);
  expect(screen.queryByText(/Design Review is new/)).toBeNull();
  expect(screen.queryByText(/Testing has no status/)).toBeNull();
});

it('Discard puts a moved status back', async () => {
  const page = await open();

  await moveTo(page, 'In Progress', /^In review/);
  await waitFor(() =>
    expect(cardsIn('review')).toEqual(['In Progress', 'Code Review', 'Ready for QA']),
  );
  // Building is needed, so emptying it warns before anything saves.
  expect(screen.getByText("Building has no status, so intake can't start tickets.")).toBeDefined();

  await page.clickText('.settings-save button', 'Discard');
  await waitFor(() => expect(cardsIn('building')).toEqual(['In Progress']));
  expect(cardsIn('review')).toEqual(['Code Review', 'Ready for QA']);
  expect(document.body.textContent).not.toContain('Unsaved:');
  expect((await page.settings.snapshot()).settings.jiraBoard.stages['3']).toBe('building');
});

it('refreshes the boards and makes another board the default straight away', async () => {
  const page = await open();

  await page.user.click(screen.getByRole('button', { name: 'Refresh boards' }));
  await waitFor(() => expect(page.calls).toContain('POST /api/jira/boards/refresh'));

  const defaultBoard = () =>
    document.querySelector<HTMLElement>('[data-setting-id="jira.defaultBoard"] button');

  await waitFor(() => expect(defaultBoard()?.hasAttribute('disabled')).toBe(false));
  await page.user.click(defaultBoard() ?? document.body);
  await page.user.click(await screen.findByRole('option', { name: 'Core Ops CORE' }));
  await waitFor(() => expect(page.calls).toContain('POST /api/jira/boards/5/default'));
  await screen.findByText('Workflow for Core Ops');
  expect([...document.querySelectorAll('.jira-key')].map((key) => key.textContent)).toEqual([
    'CORE',
    'TEST',
    'GEL',
  ]);
});

it('says in a toast when the boards fail to refresh', async () => {
  const backend = jiraBackend({ jiraBoard: DEMO_JIRA_BOARD });

  const page = await renderSettings('/settings/jira', (request) =>
    new URL(request.url).pathname === '/api/jira/boards/refresh'
      ? Response.json({ error: "Jira didn't answer." }, { status: 503 })
      : backend.handleRequest(request),
  );

  await screen.findByText('Workflow for TEST Sprint board');
  await page.user.click(screen.getByRole('button', { name: 'Refresh boards' }));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toEqual([
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't refresh the boards",
        detail: "Jira didn't answer.",
      }),
    ]),
  );
});

it('waits on the default board while the mapping has unsaved changes', async () => {
  const page = await open();

  await moveTo(page, 'Ready to Release', /^Done/);
  await waitFor(() =>
    expect(
      document
        .querySelector('[data-setting-id="jira.defaultBoard"] button')
        ?.hasAttribute('disabled'),
    ).toBe(true),
  );
  expect(screen.getByText('Save or discard your changes first.')).toBeDefined();
  // A refresh saves settings too, which would leave the draft unable to save.
  expect(screen.getByRole('button', { name: 'Refresh boards' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(page.calls).not.toContain('POST /api/jira/boards/refresh');
});

it("maps an opened board's columns without making it the default", async () => {
  const opened: JiraBoard = { ...DEMO_JIRA_BOARD, id: 5, name: 'Core Ops', projectKeys: ['CORE'] };
  const backend = jiraBackend({ jiraBoard: DEMO_JIRA_BOARD, jiraBoards: [opened] });
  const page = await renderSettings('/settings/jira', backend.handleRequest);

  await screen.findByText('Workflow for TEST Sprint board');

  const mappedBoard = () =>
    document.querySelector<HTMLElement>('[data-setting-id="jira.mappedBoard"] button');

  await page.user.click(mappedBoard() ?? document.body);
  await page.user.click(await screen.findByRole('option', { name: 'Core Ops' }));
  await screen.findByText('Workflow for Core Ops');
  await moveTo({ ...page, ...backend }, 'Ready to Release', /^Done/);
  await waitFor(() => expect(cardsIn('done')).toEqual(['Ready to Release']));
  await page.clickText('.settings-save button', 'Save changes');

  await waitFor(async () =>
    expect((await backend.settings.snapshot()).settings.jiraBoards?.[0]?.stages['10005']).toBe(
      'done',
    ),
  );

  const { settings } = await backend.settings.snapshot();

  expect(settings.jiraBoard).toEqual(DEMO_JIRA_BOARD);
  expect(settings.jiraBoards?.map((board) => board.name)).toEqual(['Core Ops']);
  expect(backend.calls).not.toContain('POST /api/jira/boards/5/default');
});

it('offers no board to map while only the default board is saved', async () => {
  await open();

  expect(document.querySelector('[data-setting-id="jira.mappedBoard"]')).toBeNull();
});

it("Map it on the default board's new column puts the workflow back on the default", async () => {
  const board: JiraBoard = {
    ...DEMO_JIRA_BOARD,
    columns: [
      ...DEMO_JIRA_BOARD.columns,
      { name: 'Design Review', statuses: [{ id: '10050', name: 'Design Review' }] },
    ],
  };

  const opened: JiraBoard = { ...DEMO_JIRA_BOARD, id: 5, name: 'Core Ops', projectKeys: ['CORE'] };
  const backend = jiraBackend({ jiraBoard: board, jiraBoards: [opened] });
  const page = await renderSettings('/settings/jira', backend.handleRequest);

  await screen.findByText('Workflow for TEST Sprint board');
  await page.user.click(
    document.querySelector<HTMLElement>('[data-setting-id="jira.mappedBoard"] button') ??
      document.body,
  );
  await page.user.click(await screen.findByRole('option', { name: 'Core Ops' }));
  await screen.findByText('Workflow for Core Ops');

  await page.user.click(screen.getByRole('link', { name: 'Map it' }));
  await screen.findByText('Workflow for TEST Sprint board');
  expect(document.querySelector('.jira-tray')?.textContent).toContain('Design Review');
});

it("saves a key's workflow with the page, and Default takes it off again", async () => {
  const page = await open();
  const picker = () => screen.findByRole('button', { name: /Workflow for TEST tickets/ });

  await page.user.click(await picker());
  await page.user.click(await screen.findByRole('option', { name: 'Research only' }));
  await page.clickText('.settings-save button', 'Save changes');
  await waitFor(async () =>
    expect((await page.settings.snapshot()).settings.jiraWorkflows).toEqual({
      TEST: 'research-only',
    }),
  );

  await page.user.click(await picker());
  await page.user.click(await screen.findByRole('option', { name: 'Default' }));
  await page.clickText('.settings-save button', 'Save changes');
  await waitFor(async () =>
    expect((await page.settings.snapshot()).settings.jiraWorkflows ?? {}).toEqual({}),
  );
});
