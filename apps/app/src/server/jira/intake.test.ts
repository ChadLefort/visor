import { expect, it, mock } from 'bun:test';

import type { CreateTicket } from '@visor/shared/chats/ticket';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';

import { refreshAssignedTickets, startAssignedTicket } from './intake';
import { JiraReadFailure, parseJiraIssues } from './jira';

const ticket: CreateTicket = {
  key: 'PROJ-1234',
  summary: 'Assigned ticket fixture',
  description: 'Preserve the actual acceptance criteria.',
};

const fixture = () => ({
  read: mock(async (_signal: AbortSignal) => [ticket]),
  intake: mock(async (value: CreateTicket) => value),
  signal: new AbortController().signal,
});

it('rechecks the current assigned in-progress list and preserves the full source ticket', async () => {
  const { read, intake, signal } = fixture();

  expect(await startAssignedTicket(ticket.key, intake, signal, read, DEFAULT_JIRA_BOARD)).toEqual(
    ticket,
  );
  expect(read).toHaveBeenCalledWith(signal);
  expect(intake).toHaveBeenCalledTimes(1);
  expect(intake).toHaveBeenCalledWith(ticket);
});

it('starts a sub-task or an epic by hand, which the watcher leaves alone', async () => {
  const tickets = parseJiraIssues(
    JSON.stringify(
      [
        { key: 'PROJ-7', issuetype: { name: 'Sub-task', subtask: true, hierarchyLevel: -1 } },
        { key: 'PROJ-8', issuetype: { name: 'Epic', subtask: false, hierarchyLevel: 1 } },
      ].map(({ key, issuetype }) => ({
        key,
        fields: { summary: 'Fixture', description: 'Fixture', issuetype },
      })),
    ),
  );

  const intake = mock(async (value: CreateTicket) => value);
  const signal = new AbortController().signal;

  for (const ticket of tickets) {
    expect(
      await startAssignedTicket(
        ticket.key,
        intake,
        signal,
        async () => tickets,
        DEFAULT_JIRA_BOARD,
      ),
    ).toBe(ticket);
  }

  expect(intake).toHaveBeenCalledTimes(2);
});

it('refreshes only source candidates without invoking intake', async () => {
  const { read, intake, signal } = fixture();

  expect(await refreshAssignedTickets(signal, read)).toEqual([
    { key: ticket.key, summary: ticket.summary },
  ]);
  expect(read).toHaveBeenCalledWith(signal);
  expect(intake).not.toHaveBeenCalled();
});

it('rejects invalid or foreign keys before any external lookup', async () => {
  const { read, intake, signal } = fixture();

  for (const key of ['OTHER-1234', 'PROJ-1234 --all', '../PROJ-1234', 'PROJ-']) {
    await expect(
      startAssignedTicket(key, intake, signal, read, DEFAULT_JIRA_BOARD),
    ).rejects.toThrow('Select an assigned PROJ ticket');
  }

  expect(read).not.toHaveBeenCalled();
  expect(intake).not.toHaveBeenCalled();
});

it('checks keys and names lanes from the configured board', async () => {
  const { read, intake, signal } = fixture();

  const board: JiraBoard = {
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    columns: [
      { name: 'To Do', statuses: [{ id: '1', name: 'To Do' }] },
      { name: 'In Progress', statuses: [{ id: '3', name: 'In Progress' }] },
      { name: 'Done', statuses: [{ id: '5', name: 'Done' }] },
    ],
    stages: { 1: 'new', 3: 'building', 5: 'done' },
  };

  await expect(startAssignedTicket(ticket.key, intake, signal, read, board)).rejects.toThrow(
    'Select an assigned TEST ticket',
  );
  expect(read).not.toHaveBeenCalled();
  await expect(startAssignedTicket('TEST-412', intake, signal, read, board)).rejects.toThrow(
    'no longer assigned to you in In Progress',
  );
});

it('does not admit stale baseline candidates that no longer match assignment and status', async () => {
  const { intake, signal } = fixture();

  await expect(
    startAssignedTicket(ticket.key, intake, signal, async () => [], DEFAULT_JIRA_BOARD),
  ).rejects.toThrow('no longer assigned');
  expect(intake).not.toHaveBeenCalled();
});

it('does not admit from an incomplete page or a failed Jira query', async () => {
  const { intake, signal } = fixture();

  await expect(
    startAssignedTicket(
      ticket.key,
      intake,
      signal,
      async () => Array.from({ length: 100 }, () => ticket),
      DEFAULT_JIRA_BOARD,
    ),
  ).rejects.toThrow('page limit');
  await expect(
    startAssignedTicket(
      ticket.key,
      intake,
      signal,
      async () => {
        throw new Error('Scripted Jira failure');
      },
      DEFAULT_JIRA_BOARD,
    ),
  ).rejects.toThrow('Run `jira me` to check it can reach Jira.');
  expect(intake).not.toHaveBeenCalled();
});

it('says why a read failed as far as how the CLI ended can tell', async () => {
  const { signal } = fixture();

  const failing = (kind: JiraReadFailure['kind']) => async () => {
    throw new JiraReadFailure(kind);
  };

  await expect(refreshAssignedTickets(signal, failing('missing'))).rejects.toThrow(
    "Visor can't find the Jira CLI, jira. Install it and run `jira init`.",
  );
  await expect(refreshAssignedTickets(signal, failing('slow'))).rejects.toThrow(
    "Jira didn't answer in time.",
  );
  await expect(refreshAssignedTickets(signal, failing('other'))).rejects.toMatchObject({
    status: 503,
    message:
      "The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira.",
  });
  await expect(refreshAssignedTickets(signal, failing('rest'))).rejects.toMatchObject({
    status: 503,
    message: 'Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.',
  });
});

it('uses direct single-issue lookup when provided instead of the JQL list reader', async () => {
  const { read, intake, signal } = fixture();
  const readOne = mock(async () => ticket as CreateTicket | undefined);

  expect(
    await startAssignedTicket(ticket.key, intake, signal, read, DEFAULT_JIRA_BOARD, readOne),
  ).toEqual(ticket);
  expect(readOne).toHaveBeenCalledWith(ticket.key, DEFAULT_JIRA_BOARD, signal);
  expect(read).not.toHaveBeenCalled();

  readOne.mockResolvedValue(undefined);
  await expect(
    startAssignedTicket(ticket.key, intake, signal, read, DEFAULT_JIRA_BOARD, readOne),
  ).rejects.toThrow('no longer assigned');
  expect(intake).toHaveBeenCalledTimes(1);
});

it('does not start a run after the requesting client cancels its lookup', async () => {
  const { intake } = fixture();
  const controller = new AbortController();

  await expect(
    startAssignedTicket(
      ticket.key,
      intake,
      controller.signal,
      async () => {
        controller.abort();

        return [ticket];
      },
      DEFAULT_JIRA_BOARD,
    ),
  ).rejects.toThrow();
  expect(intake).not.toHaveBeenCalled();
});
