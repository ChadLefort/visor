import { expect, test } from 'bun:test';

import { type ReportEvent, scrubReport } from './error-report-scrub';

const event = (): ReportEvent => ({
  exception: {
    values: [
      {
        value:
          "ENOENT: no such file, open '/Users/person/work/secret-plan.md' with token ghp_abcdefghijklmnopqrstuvwx",
        stacktrace: {
          frames: [
            {
              filename: '/Users/person/Applications/Visor/server.js',
              abs_path: '/home/person/visor/server.js',
              vars: { prompt: 'write my resignation' },
              pre_context: ['const secret = 1'],
              context_line: 'throw new Error(prompt)',
              post_context: ['}'],
            },
          ],
        },
      },
    ],
  },
  contexts: { os: { name: 'macOS' }, device: { name: "A person's Mac" }, runtime: { name: 'bun' } },
  request: { url: 'http://x/api?q=hello', headers: { cookie: 'session=1' } },
  user: { ip_address: '10.0.0.2' },
  server_name: 'a-macbook',
  breadcrumbs: [{ message: 'user typed hello' }],
  extra: { chat: 'private words' },
});

test('a report keeps the error and the system, and loses where the owner is and what they said', () => {
  const report = JSON.stringify(scrubReport(event()));

  expect(report).toContain('ENOENT');
  expect(report).toContain('macOS');

  for (const leak of [
    'person',
    'secret-plan',
    'ghp_',
    'resignation',
    'const secret',
    'throw new Error',
    'cookie',
    '10.0.0.2',
    'hello',
    'private words',
    "A person's Mac",
  ])
    expect(report).not.toContain(leak);

  expect(report).toContain('~/…/server.js');
});

test('Windows home folders are masked too', () => {
  const scrubbed = scrubReport({ message: 'EPERM C:\\Users\\Person\\Documents\\plan.txt' });

  expect(scrubbed.message).toBe('EPERM ~');
});

test('a long message is cut, so quoted content stays short', () => {
  expect(scrubReport({ message: 'x'.repeat(5000) }).message).toHaveLength(500);
});
