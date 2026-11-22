import { expect, it } from 'bun:test';

import { LINKED_PARTITION } from '@visor/shared/browser-pane-relay';
import type { Ticket } from '@visor/shared/types';

import { browserProfile, projectProfile } from './profiles';

const ticket: Ticket = {
  key: 'PROJ-1',
  source: 'local',
  kind: 'general',
  summary: 'Ticket',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-11-22T00:00:00.000Z',
  updatedAt: '2026-11-22T00:00:00.000Z',
};

it("never names a ticket's, chat's or project's own profile like a linked pane's", () => {
  const keys = ['PROJ-1', 'LINKED-0123456789', 'chat-01234567-89ab-4cde-8f01-23456789abcd'];

  const names = [
    ...keys.map((key) => browserProfile({ ...ticket, key }, new Set())),
    browserProfile({ ...ticket, kind: 'chat' }, new Set()),
    projectProfile('/work/linked-0123456789abcdef-0123456789abcdef'),
  ];

  expect(names.filter((name) => LINKED_PARTITION.test(name))).toEqual([]);
});
