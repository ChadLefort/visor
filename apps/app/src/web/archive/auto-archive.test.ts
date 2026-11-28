import { expect, it } from 'bun:test';

import type { GithubPull, GithubPulls } from '@visor/shared/github';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import type { Ticket } from '@visor/shared/types';

import { dashboard, generalTicket } from '~/web/local-tasks/test-fixtures';

import { archiveCandidates, autoArchiveReasons, pullsToSettle } from './auto-archive';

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

const pull = (repository: string, number: number): GithubPull => ({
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
    autoArchiveReasons(items, {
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

  // A sub-task the board doesn't list can't hold it back.
  const unlisted = chat('unlisted', {
    linkedTicket: { key: 'PROJ-1' },
    linkedTickets: [{ key: 'PROJ-99' }],
  });

  expect(
    autoArchiveReasons([both, waiting, unlisted], {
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

  expect(pullsToSettle([open], pulls(pull('owner/app', 2)))).toBe(false);
  expect(pullsToSettle([merged, open], pulls(pull('owner/app', 2)))).toBe(true);
  expect(
    autoArchiveReasons([merged, open, ticketed], {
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
    // Out of Needs you, but still waiting on the owner here or on the instance it started.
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
      autoArchiveReasons([chat('a', { ...linked, ...extra })], {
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
    autoArchiveReasons(items, {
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
    stages: { 10003: 'testing', 10005: 'merged' },
  };

  const items = [
    chat('testing', { linkedTicket: { key: 'TEST-1' } }),
    chat('released', { linkedTicket: { key: 'TEST-2' } }),
  ];

  expect(
    autoArchiveReasons(items, {
      board,
      issues: [
        issue('TEST-1', 'Ready to Release', { statusId: '10003' }),
        issue('TEST-2', 'Released soon', { statusId: '10005' }),
      ],
    }),
  ).toEqual([{ key: 'released', reason: 'jira:TEST-2:Released soon' }]);
});
