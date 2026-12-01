import { expect, test } from 'bun:test';

import { logSections, stepLogs } from './log';

const LOG = [
  'e2e\tSet up job\t2026-10-21T16:13:17Z Current runner version',
  'e2e\tSet up job\t2026-10-21T16:13:17Z Runner Image',
  'e2e\tE2E tests\t\uFEFF2026-10-21T16:14:00Z ^[[36;1m71 passed^[[0m',
  'continued without a prefix',
  'e2e\tUnknown step\t2026-10-21T16:15:00Z extra',
  '',
].join('\n');

test('splits a gh job log into per-step sections', () => {
  expect(logSections(LOG)).toEqual([
    {
      step: 'Set up job',
      lines: ['2026-10-21T16:13:17Z Current runner version', '2026-10-21T16:13:17Z Runner Image'],
    },
    { step: 'E2E tests', lines: ['2026-10-21T16:14:00Z 71 passed', 'continued without a prefix'] },
    { step: 'Unknown step', lines: ['2026-10-21T16:15:00Z extra'] },
  ]);
});

test('pairs steps with their sections and keeps unnamed sections as extra rows', () => {
  const { paired, extra } = stepLogs(
    [{ name: 'Set up job' }, { name: 'Upload report' }, { name: 'E2E tests' }],
    LOG,
  );

  expect(paired.map(({ step, lines }) => [step.name, lines?.length])).toEqual([
    ['Set up job', 2],
    ['Upload report', undefined],
    ['E2E tests', 2],
  ]);
  expect(extra).toEqual([
    { step: undefined, name: 'Unknown step', lines: ['2026-10-21T16:15:00Z extra'] },
  ]);
  expect(stepLogs([{ name: 'Build' }], undefined).paired[0]?.lines).toBeUndefined();
});

test('adjacent steps with the same name keep their own sections', () => {
  const log = [
    'unit\tRun tests\t\uFEFF2026-10-21T16:14:00Z first',
    'unit\tRun tests\t2026-10-21T16:14:01Z first again',
    'unit\tRun tests\t\uFEFF2026-10-21T16:14:02Z second',
  ].join('\n');

  const { paired, extra } = stepLogs([{ name: 'Run tests' }, { name: 'Run tests' }], log);

  expect(paired.map(({ lines }) => lines)).toEqual([
    ['2026-10-21T16:14:00Z first', '2026-10-21T16:14:01Z first again'],
    ['2026-10-21T16:14:02Z second'],
  ]);
  expect(extra).toEqual([]);
});

test('job log timestamps and markers keep their offsets', async () => {
  const { logLineParts } = await import('./log');

  expect(logLineParts('2026-10-21T16:13:17.123Z ##[group]Build')).toEqual({
    seconds: '2026-10-21T16:13:17',
    timestamp: '2026-10-21T16:13:17.123Z',
    prefix: 25,
    marker: 'group',
    markerLength: 9,
    startsStep: false,
  });
  expect(logLineParts('plain').timestamp).toBeUndefined();
  expect(logLineParts('##[endgroup]').marker).toBe('endgroup');
});
