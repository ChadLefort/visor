import { expect, test } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  stageOutline,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';

import type { StoredItem } from '~/server/workflow/documents';

import type { StoredRun } from './documents';
import { splitStageNote } from './stages';

const workflow = workflowLookup({ workflow: DEFAULT_WORKFLOW, orchestrator: true })();

const orchestrator = (fields: Partial<StoredItem>) =>
  ({
    key: 'PROJ-1',
    kind: 'coding',
    lane: 'split',
    sourceRepo: '/dev/site',
    stage: 'combine',
    stagePlan: stageOutline(workflow, 'research', 'split'),
    results: [],
    ...fields,
  }) as StoredItem;

const RUNS: StoredRun[] = [
  {
    key: 'task-1',
    line: 'api',
    title: 'API part',
    state: 'handed-back',
    branch: 'PROJ-1-api',
    project: '/dev/site',
  },
  {
    key: 'task-2',
    line: 'docs',
    title: 'Docs part',
    state: 'handed-back',
    branch: 'PROJ-1-docs',
    project: '/dev/docs',
  },
  { key: 'task-3', line: 'web', title: 'Web part', state: 'stopped', project: '/dev/site' },
];

test('Combine hears each run, its branch, the one it cannot combine and the one that stopped', () => {
  const note = splitStageNote(RUNS, orchestrator({}), workflow) ?? '';

  expect(note).toContain('"API part" handed back on the branch `PROJ-1-api`, in this repository.');
  expect(note).toContain(
    '"Docs part" worked in another project, /dev/docs, on the branch `PROJ-1-docs`. It can\'t be combined here',
  );
  expect(note).toContain('"Web part" was stopped: leave it out');
  expect(note).toContain('`PROJ-1-combined`');
  expect(note).not.toContain('fetch from the remote');
});

test('Combine hears that a run on another instance may start from another commit', () => {
  const remote: StoredRun = {
    ...RUNS[0],
    key: 'task-4',
    line: 'studio',
    title: 'Studio part',
    instance: { url: 'https://studio.example.test', name: 'Studio' },
  };

  expect(splitStageNote([...RUNS, remote], orchestrator({}), workflow)).toContain(
    "A run on another instance started from that instance's checkout, which may be ahead of or behind this one. Before you say a commit on its branch was never pushed, fetch from the remote and check.",
  );
});

test('the Run stage reached by going back says how to send parts back, and nothing otherwise', () => {
  const returned = orchestrator({
    stage: 'run',
    results: [
      {
        stage: 'review',
        outcome: 'returned',
        summary: 'Short.',
        recordedAt: '2026-11-16T00:00:00.000Z',
        returnedTo: 'run',
      },
    ],
  });

  expect(splitStageNote(RUNS, returned, workflow)).toContain('`run` with `message`');
  expect(splitStageNote(RUNS, orchestrator({ stage: 'run' }), workflow)).toBeUndefined();
  expect(splitStageNote(RUNS, orchestrator({ stage: 'validate' }), workflow)).toBeUndefined();
  expect(splitStageNote(RUNS, orchestrator({ lane: undefined }), workflow)).toBeUndefined();
});
