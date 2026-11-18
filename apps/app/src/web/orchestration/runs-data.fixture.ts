import type { Ticket } from '@visor/shared/types';

import { generalTicket } from '@/web/local-tasks/test-fixtures';

const orchestrator: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-loader',
  summary: 'Rework the chamber loader',
  repository: '/fixture/chambers',
  status: 'waiting',
  lane: 'split',
  runsWaiting: [{ key: 'chat-loader-tests', summary: 'Update the loader tests', kind: 'question' }],
  runs: [
    {
      key: 'chat-loader-notes',
      title: 'Write the migration notes',
      state: 'working',
      provider: 'openai',
      instance: {
        url: 'https://tower.example.test',
        name: 'Tower',
        key: 'chat-remote-notes',
        path: '/chat/chat-remote-notes',
      },
    },
  ],
};

const runOf = { key: orchestrator.key, summary: orchestrator.summary };

const run = (key: string, summary: string, change: Partial<Ticket>): Ticket => ({
  ...generalTicket,
  kind: 'chat',
  key,
  summary,
  repository: orchestrator.repository,
  runOf,
  ...change,
});

/**
 * An orchestrator waiting on one of its three runs here, one of which works in another project,
 * with a fourth on another instance.
 */
export const orchestratorChats: Ticket[] = [
  orchestrator,
  run('chat-loader-tests', 'Update the loader tests', {
    status: 'waiting',
    provider: 'anthropic',
    question: 'Keep the snapshot tests?',
    createdAt: '2026-01-01T00:01:00.000Z',
  }),
  run('chat-loader-modules', 'Split the loader into modules', {
    status: 'running',
    createdAt: '2026-01-01T00:02:00.000Z',
  }),
  run('chat-loader-fixtures', 'Port the chamber fixtures', {
    status: 'waiting',
    repository: '/fixture/fixtures',
    createdAt: '2026-01-01T00:03:00.000Z',
  }),
];
