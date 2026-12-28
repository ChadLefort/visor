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

  const { agents } = await shownTranscript(
    adapter,
    session,
    { HOME: '/home' },
    undefined,
    undefined,
  );

  expect(agents.map(({ id }) => id)).toEqual([
    'new-running',
    'old-running',
    'new-done',
    'old-done',
  ]);
});

test("shows the transcript of a workflow's agent picked among them", async () => {
  const adapter = {
    subagents: async () => ({
      agents: [agent('own', 'done', 1)],
      workflows: [
        { id: 'wf_1', name: 'review', state: 'running', agents: [agent('checker', 'running', 2)] },
      ],
      watchPaths: [],
    }),
  } as unknown as TranscriptAdapter;

  const shown = await shownTranscript(adapter, session, { HOME: '/home' }, 'checker', undefined);

  expect(shown.transcript.filePath).toBe('/sessions/checker.jsonl');
  expect(shown.agents.map(({ id }) => id)).toEqual(['own']);
  expect(shown.workflows).toEqual([
    {
      id: 'wf_1',
      name: 'review',
      state: 'running',
      progress: 'Running · 0 of 1 finished',
      agents: [{ id: 'checker', name: 'checker', state: 'running' }],
    },
  ]);
});
