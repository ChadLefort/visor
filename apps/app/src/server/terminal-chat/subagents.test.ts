import { expect, test } from 'bun:test';

import type { TranscriptAdapter, TranscriptSubagent } from './adapters/types';
import { shownTranscript } from './subagents';

const session = { id: 'main', filePath: '/sessions/main.jsonl', updatedAt: 1 };

const agent = (id: string, state: TranscriptSubagent['state'], createdAt: number) => ({
  id,
  name: id,
  state,
  createdAt,
  updatedAt: createdAt,
  filePath: `/sessions/${id}.jsonl`,
});

test('running subagents come first, each group newest first', async () => {
  const adapter = {
    subagents: async () => ({
      agents: [
        agent('old-done', 'done', 1),
        agent('old-running', 'running', 2),
        agent('new-done', 'done', 4),
        agent('new-running', 'running', 3),
      ],
      watchPaths: [],
    }),
  } as unknown as TranscriptAdapter;

  const { agents } = await shownTranscript(adapter, session, '/home', undefined);

  expect(agents.map(({ id }) => id)).toEqual([
    'new-running',
    'old-running',
    'new-done',
    'old-done',
  ]);
});
