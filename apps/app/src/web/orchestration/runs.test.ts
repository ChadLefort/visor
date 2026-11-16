import { expect, test } from 'bun:test';

import type { Run } from '@visor/shared/orchestration';

import { orchestratorReason, runDetail, startLabel } from './runs';

test('Needs you says which run waits and how many more do', () => {
  const run = (summary: string) => ({ key: summary, summary, kind: 'question' as const });

  expect(orchestratorReason({ runsWaiting: [run('Update the loader tests')] })).toBe(
    'Update the loader tests asks a question',
  );
  expect(
    orchestratorReason({
      runsWaiting: [
        run('Update the loader tests'),
        { ...run('Port the fixtures'), kind: 'approval' },
      ],
    }),
  ).toBe('Update the loader tests asks a question and 1 more');
  // A proposal waiting for Start reads as the server asks it, and only on an orchestrator.
  expect(orchestratorReason({ lane: 'split', question: 'Split into 3 conversations?' })).toBe(
    'Split into 3 conversations?',
  );
  expect(orchestratorReason({ question: 'Which light?' })).toBeUndefined();
});

test('the Start button counts the conversations, or the ones a split under way adds', () => {
  expect(startLabel(1, false)).toBe('Start 1 conversation');
  expect(startLabel(3, false)).toBe('Start 3 conversations');
  expect(startLabel(2, true)).toBe('Start 2 more');
});

test("a run's line names its stage, a project apart from the orchestrator's, and why it waits", () => {
  const run: Run = { key: 'chat-1', line: 'tests', title: 'Tests', state: 'working' };

  expect(runDetail({ ...run, stage: 'Implement' }, undefined)).toBe('Implement');
  expect(runDetail({ ...run, state: 'waiting', waiting: 'approval' }, 'Studio')).toBe(
    'Studio · needs your approval',
  );
  expect(runDetail({ ...run, state: 'handed-back' }, undefined)).toBe('Handed back');
});
