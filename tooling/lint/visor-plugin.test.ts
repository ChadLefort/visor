import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { ROOT } from '../repo';

const ReportSchema = z.array(
  z.object({ messages: z.array(z.object({ ruleId: z.nullable(z.string()), line: z.number() })) }),
);

const flaggedLines = async (rule: string, file: string, lines: string[]) => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      'lint',
      '--no-script',
      '--stdin',
      '--stdin-filename',
      file,
      '--format',
      'json',
    ],
    { cwd: ROOT, stdin: new Blob([lines.join('\n')]), stdout: 'pipe', stderr: 'pipe' },
  );

  const report = ReportSchema.parse(JSON.parse(await new Response(child.stdout).text()));

  return report.flatMap(({ messages }) =>
    messages.filter(({ ruleId }) => ruleId === rule).map(({ line }) => line),
  );
};

const QUERY_KEYS = 'visor/no-inline-query-keys';

const WEB_FILE = 'apps/app/src/web/example/example.ts';

test('flags a query key written inline as an array that starts with a string', async () => {
  const flagged = [
    "export const a = { queryKey: ['tools'] };",
    "export const b = (id: string) => ({ queryKey: ['github', 'pull', id] });",
    "export const c = { queryKey: ['jira'] as const };",
    "export const d = { queryKey: ['jira'] satisfies readonly string[] };",
    "export const e = { 'queryKey': ['quoted'] };",
    'export const f = { queryKey: [`template`] };',
    "export const g = { queryKey: [\n  'multi',\n  1,\n] };",
  ];

  for (const file of [WEB_FILE, 'packages/cli-shared/src/example/example.ts']) {
    expect(await flaggedLines(QUERY_KEYS, file, flagged)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  }
});

test('lets owned keys and keys that start with something else through', async () => {
  const allowed = [
    "const SESSION_KEY = ['session'] as const;",
    'const key = (id: string) => [...SESSION_KEY, id] as const;',
    'const queryKey = SESSION_KEY;',
    'export const a = { queryKey: SESSION_KEY };',
    "export const b = { queryKey: [...SESSION_KEY, 'passkeys'] };",
    "export const c = { queryKey: key('one') };",
    'export const d = { queryKey: [1] };',
    "export const e = (id: string) => ({ queryKey: [`${id}`, 'x'] });",
    "export const f = { mutationKey: ['save'] };",
    "export const g = { [queryKey[0]]: ['x'] };",
    'export const h = "refetchQueries({ queryKey: [\'instructions\'] })";',
    'export const i = { queryKey };',
  ];

  const source = [...allowed, "export const flagged = { queryKey: ['tools'] };"];

  expect(await flaggedLines(QUERY_KEYS, WEB_FILE, source)).toEqual([allowed.length + 1]);
  expect(await flaggedLines(QUERY_KEYS, 'apps/app/src/web/data/query-keys.ts', source)).toEqual([]);
});

const TEST_SLEEPS = 'visor/test-sleeps';

test('flags fixed waits a test awaits, directly or through a helper', async () => {
  const source = [
    "import * as timers from 'node:timers/promises';",
    "import { setTimeout as delay } from 'node:timers/promises';",
    'export const tick = () => Bun.sleep(0);',
    'export const settle = () =>',
    '  new Promise((resolve) => {',
    '    setTimeout(resolve, 0);',
    '  });',
    'export const run = async (sleep: (ms: number) => Promise<void>) => {',
    '  await Bun.sleep(20);',
    '  await sleep(5);',
    '  await delay(5);',
    '  await timers.setTimeout(5);',
    '  await new Promise((resolve) => window.setTimeout(() => resolve(), 10));',
    '};',
  ];

  expect(await flaggedLines(TEST_SLEEPS, 'apps/app/src/example/example.test.ts', source)).toEqual([
    3, 5, 9, 10, 11, 12, 13,
  ]);
});

test('leaves deadlines, slow fakes, frame waits and fixtures alone', async () => {
  const source = [
    'export const run = async (store: { set: (value: string) => Promise<string> }) => {',
    '  await new Promise((_resolve, reject) => {',
    "    setTimeout(() => reject(new Error('timeout')), 1000);",
    '  });',
    '  store.set = (value) =>',
    '    new Promise((resolve) => {',
    '      setTimeout(() => resolve(value), 100);',
    '    });',
    '  await new Promise((resolve) => {',
    '    requestAnimationFrame(() => requestAnimationFrame(resolve));',
    '  });',
    '  void Bun.sleep(5).then(() => undefined);',
    '  await Bun.sleep(5);',
    '};',
  ];

  expect(
    await flaggedLines(TEST_SLEEPS, 'apps/app/src/example/example.browser.ts', source),
  ).toEqual([13]);
  expect(await flaggedLines(TEST_SLEEPS, 'packages/testing/src/poll.fixture.ts', source)).toEqual(
    [],
  );
});

test('a disable keeps a real wait only when it says why', async () => {
  const source = [
    'export const run = async () => {',
    `  // oxlint-disable-next-line ${TEST_SLEEPS} -- Chrome allows two captures a second`,
    '  await Bun.sleep(550);',
    `  // oxlint-disable-next-line ${TEST_SLEEPS}`,
    '  await Bun.sleep(550);',
    '};',
  ];

  expect(await flaggedLines(TEST_SLEEPS, 'apps/app/src/example/example.test.ts', source)).toEqual([
    4,
  ]);
});
