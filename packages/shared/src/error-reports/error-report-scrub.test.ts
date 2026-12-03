import { expect, test } from 'bun:test';

import { scrubReport } from './error-report-scrub';
import type { ReportEvent } from './error-report-scrub';
import cases from './error-report-scrub.fixtures.json';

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
      {
        value: 'Caused by: git said src/private/plan.ts is missing at https://x.example/a?q=hello',
      },
    ],
  },
  contexts: { os: { name: 'macOS' }, device: { name: "A person's Mac" }, runtime: { name: 'bun' } },
  request: { url: 'http://x/api?q=hello', headers: { cookie: 'session=1' } },
  user: { ip_address: '10.0.0.2' },
  server_name: 'a-macbook',
  transaction: '/chat/XYZ-123',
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
    'private/plan',
    'x.example',
    'q=hello',
    'ghp_',
    'resignation',
    'const secret',
    'throw new Error',
    'cookie',
    '10.0.0.2',
    'hello',
    'XYZ-123',
    'private words',
    "A person's Mac",
  ]) {
    expect(report).not.toContain(leak);
  }

  expect(report).toContain('~/…/server.js');
});

test.each(cases)('a message reads the same on every client: $input', ({ input, output }) => {
  const scrubbed = scrubReport({
    message: input,
    logentry: { message: input },
    exception: { values: [{ value: input }, { value: input }] },
  });

  expect(scrubbed.message).toBe(output);
  expect(scrubbed.logentry?.message).toBe(output);
  expect(scrubbed.exception?.values?.map(({ value }) => value)).toEqual([output, output]);
});

test("a page's script is named by its path, not the address the owner reached Visor at", () => {
  const frame = (filename: string) => ({ filename, abs_path: filename });

  const scrubbed = scrubReport({
    exception: {
      values: [
        {
          stacktrace: {
            frames: [
              frame('http://192.168.1.20:4310/assets/index-abc.js?v=1'),
              frame('https://visor-tower.local/assets/chat-def.js#top'),
              frame('app:///server.js'),
            ],
          },
        },
      ],
    },
  });

  expect(
    scrubbed.exception?.values?.[0]?.stacktrace?.frames?.map(({ filename }) => filename),
  ).toEqual(['/assets/index-abc.js', '/assets/chat-def.js', 'app:///server.js']);
  expect(JSON.stringify(scrubbed)).not.toMatch(/192\.168|visor-tower/);
});
