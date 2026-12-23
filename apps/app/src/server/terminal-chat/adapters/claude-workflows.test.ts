import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { listClaudeWorkflows } from './claude-workflows';

const jsonl = (...entries: object[]) => entries.map((entry) => JSON.stringify(entry)).join('\n');

let project = '';

beforeAll(async () => {
  project = await mkdtemp(join(tmpdir(), 'visor-claude-workflows-'));
});

afterAll(() => rm(project, { recursive: true, force: true }));

const started = (agentId: string, label: string, phase: string) => ({
  type: 'started',
  agentId,
  label,
  phase,
});

const put = async (path: string, text: string, at: number) => {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text);
  await utimes(path, at, at);
};

type Run = { id: string; name: string; at: number; journal: object[]; ended?: string };

const listed = async (session: string, runs: Run[], processStartedAt = 0) => {
  const own = join(project, session);

  for (const { id, name, at, journal, ended } of runs) {
    await put(join(own, 'workflows', 'scripts', `${name}-${id}.js`), '', at);
    await put(join(own, 'subagents', 'workflows', id, 'journal.jsonl'), jsonl(...journal), at);

    if (ended) {
      await put(join(own, 'workflows', `${id}.json`), JSON.stringify({ status: ended }), at + 1);
    }
  }

  return listClaudeWorkflows(
    { id: session, filePath: join(project, `${session}.jsonl`), updatedAt: 0 },
    processStartedAt,
  );
};

test('follows a running workflow through its journal, agent by agent', async () => {
  const { workflows, watchPaths } = await listed('running', [
    {
      id: 'wf_1a-2b',
      name: 'review-changes',
      at: 100,
      journal: [
        { type: 'launched' },
        started('a1', 'Find bugs', 'Review'),
        started('a2', 'Check tests', 'Review'),
        started('a3', 'Check docs', 'Review'),
        { type: 'result', agentId: 'a1' },
        { type: 'failed', agentId: 'a3' },
      ],
    },
  ]);

  const directory = join(project, 'running', 'subagents', 'workflows', 'wf_1a-2b');

  expect(workflows).toMatchObject([
    {
      id: 'wf_1a-2b',
      name: 'review-changes',
      state: 'running',
      agents: [
        {
          name: 'Find bugs',
          description: 'Review',
          state: 'done',
          filePath: join(directory, 'agent-a1.jsonl'),
        },
        { name: 'Check tests', state: 'running' },
        { name: 'Check docs', state: 'failed' },
      ],
    },
  ]);
  expect(watchPaths).toContain(join(directory, 'journal.jsonl'));
});

test('lists the newest runs first, with how each one ended', async () => {
  const journal = [started('a1', 'Find bugs', 'Review')];

  const { workflows } = await listed('ended', [
    { id: 'wf_1', name: 'first', at: 100, journal, ended: 'completed' },
    { id: 'wf_2', name: 'second', at: 200, journal, ended: 'killed' },
  ]);

  expect(workflows.map(({ name, state, agents }) => [name, state, agents[0]?.state])).toEqual([
    ['second', 'stopped', 'stopped'],
    ['first', 'done', 'stopped'],
  ]);
});

test('a run cut off with its Claude Code no longer runs, though nothing records its end', async () => {
  const run = {
    id: 'wf_1',
    name: 'review',
    at: 100,
    journal: [started('a1', 'Find bugs', 'Review')],
  };

  const { workflows } = await listed('cut-off', [run], 200_000);

  expect(workflows).toMatchObject([{ state: 'stopped', agents: [{ state: 'stopped' }] }]);
});
