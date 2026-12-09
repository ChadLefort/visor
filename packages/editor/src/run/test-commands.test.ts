import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { taskCommands, taskFiles } from './project-tasks';
import { shellQuote, testCommand } from './test-commands';
import type { TestName } from './test-names';

const directory = mkdtempSync(join(tmpdir(), 'visor-shell-quote-'));

writeFileSync(join(directory, 'matched.ts'), '');
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const shell = async (word: string) => {
  const process = Bun.spawn(['sh', '-c', `printf %s ${word}`], { cwd: directory, stdout: 'pipe' });

  return new Response(process.stdout).text();
};

test('shell quoting gives back exactly what went in, whatever it holds', async () => {
  for (const text of [
    'plain/path.ts',
    'with space',
    "it's",
    '$(printf INJECTED)',
    '`whoami`',
    '; printf INJECTED',
    '"quoted"',
    String.raw`back\slash`,
    '*.ts',
    '!history',
    'ends with \\',
    '',
    '-rf',
    'résumé 日本語',
  ]) {
    expect(await shell(shellQuote(text))).toBe(text);
  }
});

test('anything that would act as a key at a prompt is written out', () => {
  expect(shellQuote('a\nb')).toBe(String.raw`$'a\x0ab'`);
  expect(shellQuote('stop\u0003')).toBe(String.raw`$'stop\x03'`);
  expect(shellQuote("it's\t\\")).toBe(String.raw`$'it\'s\x09\\'`);

  // eslint-disable-next-line no-control-regex -- Checking none of them got through.
  expect(shellQuote('a\u0015b\u001b[A\r\u007f')).not.toMatch(/[\u0000-\u001f\u007f]/);
});

test('what needs no quoting stays easy to read and to run again', () => {
  expect(shellQuote('./src/a.test.ts')).toBe('./src/a.test.ts');
});

const name = (parts: string[], group = false): TestName => ({ parts, group });

type Files = Record<string, string>;

const command = async (files: Files, path: string, names?: TestName[]) =>
  testCommand(
    {
      files: new Set(Object.keys(files)),
      path,
      readText: async (read) => files[read],
    },
    names,
  );

const TEST = 'src/a b.test.ts';
const NAMES = [name(["it's"])];

test('a name becomes a pattern that only fits that test', async () => {
  const bunTest = (names: TestName[]) =>
    command({ 'bun.lock': '', 'package.json': '{}', 'a.test.ts': '' }, 'a.test.ts', names);

  expect(await bunTest([name(['adds (a+b)?'])])).toBe(
    String.raw`bun test ./a.test.ts -t 'adds \(a\+b\)\?$'`,
  );
  expect(await bunTest([name(['outer'], true), name(['inner'])])).toBe(
    "bun test ./a.test.ts -t 'outer inner$'",
  );
  expect(await bunTest([name(['outer'], true)])).toBe('bun test ./a.test.ts -t outer');
  expect(await bunTest([name(['adds ', '*', ' up'])])).toBe(
    "bun test ./a.test.ts -t 'adds .* up$'",
  );
});

test('bun runs a Bun project, from what its lockfile and scripts say', async () => {
  expect(await command({ 'bun.lock': '', 'package.json': '{}', [TEST]: '' }, TEST)).toBe(
    "bun test './src/a b.test.ts'",
  );
  expect(await command({ 'bun.lock': '', 'package.json': '{}', [TEST]: '' }, TEST, NAMES)).toBe(
    String.raw`bun test './src/a b.test.ts' -t 'it'\''s$'`,
  );
  expect(
    await command(
      { 'package.json': '{"scripts":{"test":"bun test --bail"}}', 'a.test.ts': '' },
      'a.test.ts',
    ),
  ).toBe('bun test ./a.test.ts');
});

test('a config or a dependency picks the runner, through the lockfile’s manager', async () => {
  const vitest = await command(
    { 'pnpm-lock.yaml': '', 'package.json': '{}', 'vitest.config.ts': '', 'a.test.ts': '' },
    'a.test.ts',
    NAMES,
  );

  expect(vitest).toBe(String.raw`pnpm exec vitest run a.test.ts -t 'it'\''s$'`);

  expect(
    await command(
      {
        'yarn.lock': '',
        'package.json': '{"devDependencies":{"jest":"29"}}',
        'a.test.ts': '',
      },
      'a.test.ts',
    ),
  ).toBe('yarn jest --runTestsByPath a.test.ts');

  expect(
    await command(
      {
        'package-lock.json': '',
        'package.json': '{"devDependencies":{"vitest":"3"}}',
        'a.test.ts': '',
      },
      'a.test.ts',
    ),
  ).toBe('npx vitest run a.test.ts');

  expect(
    await command(
      { 'bun.lock': '', 'package.json': '{}', 'jest.config.js': '', 'a.test.ts': '' },
      'a.test.ts',
    ),
  ).toBe('bunx jest --runTestsByPath a.test.ts');
});

test('a package.json that names its manager wins over the lockfile', async () => {
  const manifest = '{"packageManager":"pnpm@9.1.0","devDependencies":{"vitest":"3"}}';

  expect(
    await command(
      { 'package-lock.json': '', 'package.json': manifest, 'a.test.ts': '' },
      'a.test.ts',
    ),
  ).toBe('pnpm exec vitest run a.test.ts');
  expect(
    taskCommands(
      new Set(['package-lock.json']),
      'package.json',
      '{"packageManager":"pnpm@9.1.0","scripts":{"build":"x"}}',
    ),
  ).toEqual(['pnpm run build']);
});

test('a package further in runs from its own directory, in a subshell so it runs again', async () => {
  expect(
    await command(
      {
        'bun.lock': '',
        'package.json': '{}',
        "packages/it's/package.json": '{}',
        "packages/it's/x.test.ts": '',
      },
      "packages/it's/x.test.ts",
    ),
  ).toBe(String.raw`(cd 'packages/it'\''s' && bun test ./x.test.ts)`);
});

test('with nothing to go on it doesn’t guess, or fetch a runner', async () => {
  expect(await command({ 'package.json': '{}', 'a.test.ts': '' }, 'a.test.ts')).toBeUndefined();
  expect(
    await command({ 'package.json': 'not json', 'a.test.ts': '' }, 'a.test.ts'),
  ).toBeUndefined();
  expect(await command({ 'a.txt': '' }, 'a.txt')).toBeUndefined();
});

test('Rust, Python and Go', async () => {
  const test_ = [name(['adds'])];

  expect(await command({ 'Cargo.toml': '', 'src/a/b.rs': '' }, 'src/a/b.rs', test_)).toBe(
    'cargo test adds',
  );
  expect(await command({ 'Cargo.toml': '', 'src/a/b.rs': '' }, 'src/a/b.rs')).toBe(
    'cargo test a::b::',
  );
  expect(await command({ 'Cargo.toml': '', 'src/lib.rs': '' }, 'src/lib.rs')).toBe('cargo test');
  expect(await command({ 'Cargo.toml': '', 'tests/api.rs': '' }, 'tests/api.rs')).toBe(
    'cargo test --test api',
  );
  expect(await command({ 'src/lib.rs': '' }, 'src/lib.rs')).toBeUndefined();

  expect(
    await command({ 'uv.lock': '', 'pyproject.toml': '', 't/test_a.py': '' }, 't/test_a.py', [
      name(['TestA'], true),
      name(['test_b']),
    ]),
  ).toBe('uv run pytest t/test_a.py::TestA::test_b');
  expect(await command({ 't/test_a.py': '' }, 't/test_a.py')).toBe('pytest t/test_a.py');

  expect(
    await command({ 'go.mod': '', 'pkg/a_test.go': '' }, 'pkg/a_test.go', [name(['TestA'])]),
  ).toBe("go test ./pkg -run '^TestA$'");
  expect(await command({ 'go.mod': '', 'a_test.go': '' }, 'a_test.go')).toBe('go test .');
});

test('tasks are a package’s scripts and a Makefile’s or justfile’s targets', () => {
  const files = new Set(['bun.lock', 'package.json', 'Makefile', 'justfile']);
  const tasks = (path: string, text: string) => taskCommands(files, path, text);

  expect(tasks('package.json', '{"scripts":{"build":"x","test:unit":"y","bad":3}}')).toEqual([
    'bun run build',
    'bun run test:unit',
  ]);
  expect(tasks('package.json', 'not json')).toEqual([]);
  expect(tasks('package.json', '{"scripts":[]}')).toEqual([]);

  expect(
    tasks(
      'Makefile',
      'VAR := 1\nOTHER = 2\n.PHONY: all\nall: build\n\techo hi\nbuild:\n%.o: %.c\nall: more\n',
    ),
  ).toEqual(['make all', 'make build']);

  expect(
    tasks(
      'justfile',
      'set shell := ["sh"]\nalias b := build\nbuild:\n  go\n@test name="x":\n_hidden:\n',
    ),
  ).toEqual(['just build', 'just test']);
});

test('each task’s command is quoted and runs from where its file is', () => {
  const files = new Set(['bun.lock', 'package.json', 'pkg/Makefile', 'pkg/justfile']);

  expect(taskCommands(files, 'package.json', '{"scripts":{"build":"x","a b;c":"y"}}')).toEqual([
    'bun run build',
    "bun run 'a b;c'",
  ]);
  expect(taskCommands(files, 'pkg/Makefile', 'all:\n')).toEqual(['(cd pkg && make all)']);
  expect(taskCommands(files, 'pkg/justfile', 'go:\n')).toEqual(['(cd pkg && just go)']);
});

test('the tasks on offer are from this file’s directory up to the project’s', () => {
  const files = new Set(['package.json', 'Makefile', 'a/justfile', 'a/b/c.ts', 'other/Makefile']);

  expect(taskFiles(files, 'a/b/c.ts')).toEqual(['a/justfile', 'package.json', 'Makefile']);
  expect(taskFiles(files, undefined)).toEqual(['package.json', 'Makefile']);
});
