import { expect, test } from 'bun:test';

import { logSections, stepLogs } from '@visor/shared/ci/log';
import { CI_LOG_MAX_BYTES } from '@visor/shared/ci/view';

import { boundJobLog, createGithubFetch, readJobLog } from './rest';

const steps = [
  { name: 'Set up job', started_at: '2026-10-21T16:00:00Z', completed_at: '2026-10-21T16:00:02Z' },
  {
    name: 'Lint',
    conclusion: 'skipped',
    started_at: '2026-10-21T16:00:02Z',
    completed_at: '2026-10-21T16:00:02Z',
  },
  { name: 'Test', started_at: '2026-10-21T16:00:02Z', completed_at: '2026-10-21T16:00:09Z' },
  {
    name: 'Complete job',
    started_at: '2026-10-21T16:00:09Z',
    completed_at: '2026-10-21T16:00:10Z',
  },
];

const jobLog = (jobSteps: object[], log: string) =>
  readJobLog(
    async (path) =>
      new Response(
        path.endsWith('/logs') ? log : JSON.stringify({ name: 'unit', steps: jobSteps }),
      ),
    'owner/repo',
    9,
  );

test('job log lines go under the step that was running', async () => {
  const log = [
    '﻿2026-10-21T16:00:00.1Z Current runner version',
    '2026-10-21T16:00:02.0Z Prepared',
    '2026-10-21T16:00:02.5Z ##[group]Run bun test',
    '2026-10-21T16:00:08.0Z 12 pass',
    'a line without a time',
    '2026-10-21T16:00:10.2Z Cleaning up orphan processes',
    '',
  ].join('\n');

  expect(logSections(await jobLog(steps, log))).toEqual([
    {
      step: 'Set up job',
      lines: ['2026-10-21T16:00:00.1Z Current runner version', '2026-10-21T16:00:02.0Z Prepared'],
    },
    {
      step: 'Test',
      lines: [
        '2026-10-21T16:00:02.5Z ##[group]Run bun test',
        '2026-10-21T16:00:08.0Z 12 pass',
        'a line without a time',
      ],
    },
    { step: 'Complete job', lines: ['2026-10-21T16:00:10.2Z Cleaning up orphan processes'] },
  ]);
});

test('adjacent job steps with the same name each keep their own lines', async () => {
  const twice = [
    {
      name: 'Set up job',
      started_at: '2026-10-21T16:00:00Z',
      completed_at: '2026-10-21T16:00:01Z',
    },
    { name: 'Run tests', started_at: '2026-10-21T16:00:01Z', completed_at: '2026-10-21T16:00:03Z' },
    { name: 'Run tests', started_at: '2026-10-21T16:00:04Z', completed_at: '2026-10-21T16:00:06Z' },
  ];

  const log = [
    '\uFEFF2026-10-21T16:00:00.1Z Current runner version',
    '2026-10-21T16:00:01.5Z ##[group]Run bun test unit',
    '2026-10-21T16:00:02.0Z 12 pass',
    '2026-10-21T16:00:04.5Z ##[group]Run bun test e2e',
    '2026-10-21T16:00:05.0Z 3 pass',
  ].join('\n');

  const { paired, extra } = stepLogs(twice, await jobLog(twice, log));

  expect(paired.map(({ lines }) => lines)).toEqual([
    ['2026-10-21T16:00:00.1Z Current runner version'],
    ['2026-10-21T16:00:01.5Z ##[group]Run bun test unit', '2026-10-21T16:00:02.0Z 12 pass'],
    ['2026-10-21T16:00:04.5Z ##[group]Run bun test e2e', '2026-10-21T16:00:05.0Z 3 pass'],
  ]);
  expect(extra).toEqual([]);
});

test('steps starting in the same second keep their own lines, and a tool group stays put', async () => {
  const tied = [
    {
      name: 'Set up job',
      started_at: '2026-10-21T16:00:00Z',
      completed_at: '2026-10-21T16:00:01Z',
    },
    {
      name: 'Initialize containers',
      started_at: '2026-10-21T16:00:01Z',
      completed_at: '2026-10-21T16:00:01Z',
    },
    { name: 'Write key', started_at: '2026-10-21T16:00:01Z', completed_at: '2026-10-21T16:00:01Z' },
    { name: 'Cache', started_at: '2026-10-21T16:00:01Z', completed_at: '2026-10-21T16:00:01Z' },
    { name: 'Test', started_at: '2026-10-21T16:00:01Z', completed_at: '2026-10-21T16:00:05Z' },
    {
      name: 'Post Cache',
      started_at: '2026-10-21T16:00:05Z',
      completed_at: '2026-10-21T16:00:06Z',
    },
  ];

  const log = [
    '\uFEFF2026-10-21T16:00:00.1Z Current runner version',
    '2026-10-21T16:00:01.0Z ##[group]Checking docker version',
    '2026-10-21T16:00:01.1Z ##[group]Run echo key',
    '2026-10-21T16:00:01.2Z ##[group]Run actions/cache@v4',
    '2026-10-21T16:00:01.3Z ##[group]Run nx affected -t test',
    '2026-10-21T16:00:05.1Z ##[group]❌ > nx run app:test',
    '2026-10-21T16:00:05.2Z FAIL app.test.ts',
    '2026-10-21T16:00:05.3Z ##[error]Process completed with exit code 1.',
    '2026-10-21T16:00:05.4Z Post job cleanup.',
  ].join('\n');

  const { paired } = stepLogs(tied, await jobLog(tied, log));

  expect(paired.map(({ lines }) => lines)).toEqual([
    ['2026-10-21T16:00:00.1Z Current runner version'],
    ['2026-10-21T16:00:01.0Z ##[group]Checking docker version'],
    ['2026-10-21T16:00:01.1Z ##[group]Run echo key'],
    ['2026-10-21T16:00:01.2Z ##[group]Run actions/cache@v4'],
    [
      '2026-10-21T16:00:01.3Z ##[group]Run nx affected -t test',
      '2026-10-21T16:00:05.1Z ##[group]❌ > nx run app:test',
      '2026-10-21T16:00:05.2Z FAIL app.test.ts',
      '2026-10-21T16:00:05.3Z ##[error]Process completed with exit code 1.',
    ],
    ['2026-10-21T16:00:05.4Z Post job cleanup.'],
  ]);
});

test('a long job log keeps its end from a whole line, within the browser bound', () => {
  expect(boundJobLog('short\nlog')).toEqual({ text: 'short\nlog', truncated: false });

  const fits = 'é'.repeat(CI_LOG_MAX_BYTES / 2);

  expect(boundJobLog(fits)).toEqual({ text: fits, truncated: false });

  // The cut lands inside a two-byte character of the first line, which is dropped whole.
  const long = boundJobLog(`${'é'.repeat(CI_LOG_MAX_BYTES / 2)}\nfailed 😀\n`);

  expect(long).toEqual({ text: 'failed 😀\n', truncated: true });
  expect(boundJobLog('x'.repeat(CI_LOG_MAX_BYTES + 1))).toEqual({ text: '', truncated: true });

  const lines = boundJobLog('line\n'.repeat(CI_LOG_MAX_BYTES / 4));

  expect(lines.truncated).toBe(true);
  expect(Buffer.byteLength(lines.text)).toBeLessThanOrEqual(CI_LOG_MAX_BYTES);
  expect(lines.text.startsWith('line\n')).toBe(true);
});

test('a rejected token is read again once', async () => {
  const tokens = ['old', 'new'];
  const seen: string[] = [];
  const original = globalThis.fetch;

  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const authorization = new Headers(init.headers).get('Authorization') ?? '';

    seen.push(authorization);

    return new Response('{}', { status: authorization.endsWith('new') ? 200 : 401 });
  }) as typeof fetch;

  try {
    const github = createGithubFetch(async () => tokens.shift() ?? 'none');

    expect((await github('user')).status).toBe(200);
    expect((await github('user')).status).toBe(200);
    expect(seen).toEqual(['Bearer old', 'Bearer new', 'Bearer new']);
  } finally {
    globalThis.fetch = original;
  }
});
