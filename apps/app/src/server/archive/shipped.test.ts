import { expect, it } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { GithubPull, GithubPulls } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira/jira-panel.fixture';

import { fakeInterval } from '~/server/interval.fixture';
import { jiraDashboard, needsDependencies } from '~/server/needs/needs.fixture';
import { createNeeds } from '~/server/needs/service';

import type { ArchiveReason } from './archive';
import { archiveCandidates, createShippedArchive, pullsToSettle, shippedReasons } from './shipped';

const chat = (key: string, extra: Partial<Ticket> = {}): Ticket => ({
  ...generalTicket,
  key,
  kind: 'chat',
  ...extra,
});

const issue = (key: string, status: string, extra: Partial<JiraIssue> = {}): JiraIssue => ({
  key,
  summary: key,
  status,
  type: 'Story',
  priority: 'Medium',
  updated: '',
  ...extra,
});

const pull = (repository: string, number: number): GithubPull =>
  withStanding({
    repository,
    number,
    title: '',
    url: `https://github.com/${repository}/pull/${number}`,
    author: 'owner',
    draft: false,
    state: 'merged',
    branch: 'work',
    base: 'main',
    additions: 0,
    deletions: 0,
    review: 'none',
    mergeable: 'unknown',
    checks: 'none',
    labels: [],
    updatedAt: '',
    stage: 'merged',
    statusLabel: 'Merged',
  });

const pulls = (...authored: GithubPull[]): GithubPulls => ({
  login: 'owner',
  authored,
  reviewing: [],
});

const onPull = (number: number) => ({
  pullRequest: { number, url: `https://github.com/owner/app/pull/${number}` },
});

it('archives a conversation once its Jira ticket is released or done', () => {
  const items = [
    chat('linked', { linkedTicket: { key: 'PROJ-1' } }),
    {
      ...generalTicket,
      key: 'PROJ-2',
      source: 'jira' as const,
      kind: 'coding' as const,
      status: 'completed' as const,
    },
    chat('testing', { linkedTicket: { key: 'PROJ-3' } }),
  ];

  expect(
    shippedReasons(items, {
      board: DELIVERY_BOARD,
      issues: [
        issue('PROJ-1', 'Ready to Release'),
        issue('PROJ-2', 'Done', { statusCategory: 'done' }),
        issue('PROJ-3', 'In QA'),
      ],
    }),
  ).toEqual([
    { key: 'linked', reason: 'jira:PROJ-1:Ready to Release' },
    { key: 'PROJ-2', reason: 'jira:PROJ-2:Done' },
  ]);
});

it('archives a chat about several tickets once each the board lists has shipped', () => {
  const both = chat('both', {
    linkedTicket: { key: 'PROJ-1' },
    linkedTickets: [{ key: 'PROJ-2' }],
  });

  const waiting = chat('waiting', {
    linkedTicket: { key: 'PROJ-1' },
    linkedTickets: [{ key: 'PROJ-3' }],
  });

  const unlisted = chat('unlisted', {
    linkedTicket: { key: 'PROJ-1' },
    linkedTickets: [{ key: 'PROJ-99' }],
  });

  expect(
    shippedReasons([both, waiting, unlisted], {
      board: DELIVERY_BOARD,
      issues: [
        issue('PROJ-1', 'Ready to Release'),
        issue('PROJ-2', 'Done', { statusCategory: 'done' }),
        issue('PROJ-3', 'In QA'),
      ],
    }),
  ).toEqual([
    { key: 'both', reason: 'jira:PROJ-1:Ready to Release' },
    { key: 'unlisted', reason: 'jira:PROJ-1:Ready to Release' },
  ]);
});

it('archives a ticketless chat once its pull request merges, reading the merged list only when needed', () => {
  const merged = chat('merged', onPull(1));
  const open = chat('open', onPull(2));
  const ticketed = chat('ticketed', { ...onPull(3), linkedTicket: { key: 'PROJ-9' } });

  expect(pullsToSettle([open], pulls(pull('owner/app', 2)))).toEqual([]);
  expect(pullsToSettle([merged, open], pulls(pull('owner/app', 2)))).toEqual([
    'owner/app#1',
  ]);
  expect(
    shippedReasons([merged, open, ticketed], {
      board: DELIVERY_BOARD,
      merged: pulls(pull('owner/app', 1), pull('owner/app', 3)),
    }),
  ).toEqual([{ key: 'merged', reason: 'pull:owner/app#1:merged' }]);
});

it('leaves what is working, failed, needs the owner or is already archived', () => {
  const linked = { linkedTicket: { key: 'PROJ-1' } };
  const issues = [issue('PROJ-1', 'Ready to Release')];

  for (const extra of [
    { status: 'running' as const },
    { failure: { message: 'Down', at: '' } },
    { unseenCompletion: true as const },
    { status: 'blocked' as const },
    {
      status: 'approval' as const,
      linkedFrom: {
        instance: { url: 'https://macbook.example.test', name: 'MacBook' },
        chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
      },
    },
    {
      remoteWaiting: {
        instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
        chat: { key: 'chat-remote', summary: 'Run the audit' },
        kind: 'question' as const,
      },
    },
    { archivedAt: '2026-01-01T00:00:00.000Z' },
  ]) {
    expect(
      shippedReasons([chat('a', { ...linked, ...extra })], {
        board: DELIVERY_BOARD,
        issues,
      }),
    ).toEqual([]);
  }
});

it('leaves a pinned conversation alone', () => {
  const items = archiveCandidates({
    ...dashboard,
    chats: [
      chat('pinned', { linkedTicket: { key: 'PROJ-1' } }),
      chat('loose', { linkedTicket: { key: 'PROJ-1' } }),
    ],
    pins: [{ kind: 'item', key: 'pinned' }],
  });

  expect(
    shippedReasons(items, {
      board: DELIVERY_BOARD,
      issues: [issue('PROJ-1', 'Done', { statusCategory: 'done' })],
    }),
  ).toEqual([{ key: 'loose', reason: 'jira:PROJ-1:Done' }]);
});

it("archives by the board's mapping, not by a status's name", () => {
  const board: JiraBoard = {
    id: 1,
    name: 'TEST Sprint board',
    projectKeys: ['TEST'],
    columns: [
      { name: 'QA', statuses: [{ id: '10003', name: 'Ready to Release' }] },
      { name: 'Release', statuses: [{ id: '10005', name: 'Released soon' }] },
    ],
    stages: { 10_003: 'testing', 10_005: 'merged' },
  };

  const items = [
    chat('testing', { linkedTicket: { key: 'TEST-1' } }),
    chat('released', { linkedTicket: { key: 'TEST-2' } }),
  ];

  expect(
    shippedReasons(items, {
      board,
      issues: [
        issue('TEST-1', 'Ready to Release', { statusId: '10003' }),
        issue('TEST-2', 'Released soon', { statusId: '10005' }),
      ],
    }),
  ).toEqual([{ key: 'released', reason: 'jira:TEST-2:Released soon' }]);
});

const watching = async (chats: Ticket[], off: string[] = []) => {
  const archived: ArchiveReason[][] = [];
  const reads = { pulls: 0, issues: 0, merged: 0 };
  const board = { chats, sidebar: { off } };

  const needs = createNeeds(
    needsDependencies({
      pulls: async () => {
        reads.pulls += 1;

        return pulls(pull('owner/app', 2));
      },
      issues: async () => {
        reads.issues += 1;

        return [issue('PROJ-1', 'Done', { statusCategory: 'done' })];
      },
    }),
  );

  const shipped = createShippedArchive({
    dashboard: async () => jiraDashboard(board),
    work: needs.work,
    merged: async () => {
      reads.merged += 1;

      return pulls(pull('owner/app', 1), pull('owner/app', 3));
    },
    archive: async (reasons) => {
      archived.push(reasons);
    },
  });

  const timer = fakeInterval({ start: async () => shipped.start(), close: shipped.close });

  await timer.start();

  return { archived, reads, board, fire: timer.fire };
};

it('archives shipped work on its own, looking up merged pull requests once per set', async () => {
  const { archived, reads, board, fire } = await watching([
    chat('ticket', { linkedTicket: { key: 'PROJ-1' } }),
    chat('merged', onPull(1)),
    chat('open', onPull(2)),
  ]);

  const first = [
    { key: 'ticket', reason: 'jira:PROJ-1:Done' },
    { key: 'merged', reason: 'pull:owner/app#1:merged' },
  ];

  await fire();
  await fire();
  expect(archived).toEqual([first, first]);
  expect(reads.merged).toBe(1);

  board.chats = [chat('next', onPull(3))];
  await fire();
  expect(archived.at(-1)).toEqual([{ key: 'next', reason: 'pull:owner/app#3:merged' }]);
  expect(reads.merged).toBe(2);
});

it('asks GitHub and Jira nothing with no work to follow, or with their views off', async () => {
  const idle = await watching([chat('plain')]);

  await idle.fire();
  expect(idle.reads).toEqual({ pulls: 0, issues: 0, merged: 0 });

  const off = await watching(
    [chat('ticket', { linkedTicket: { key: 'PROJ-1' } }), chat('merged', onPull(1))],
    ['github', 'jira'],
  );

  await off.fire();
  expect(off.archived).toEqual([]);
  expect(off.reads).toEqual({ pulls: 0, issues: 0, merged: 0 });
});
