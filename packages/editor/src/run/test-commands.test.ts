import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { justRecipes, makeTargets, packageScripts, taskCommands, taskFiles } from './project-tasks';
import { namePattern, shellQuote, testCommand } from './test-commands';
import type { TestName } from './test-names';

// The shell runs in a folder of its own with one file in it, so a pattern that got through would
// expand to that file and show.
const folder = mkdtempSync(join(tmpdir(), 'visor-shell-quote-'));

writeFileSync(join(folder, 'matched.ts'), '');
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const shell = async (word: string) => {
  const process = Bun.spawn(['sh', '-c', `printf %s ${word}`], { cwd: folder, stdout: 'pipe' });

  return new Response(process.stdout).text();
};

test('shell quoting gives back exactly what went in, whatever it holds', async () => {
  for (const text of [
    'plain/path.ts',
    'with space',
    "it's",
    // Harmless if the quoting ever fails: what gets through only prints, and the output shows it.
    '$(printf INJECTED)',
    '`whoami`',
    '; printf INJECTED',
    '"quoted"',
    'back\\slash',
    '*.ts',
    '!history',
    'ends with \\',
    '',
    '-rf',
    'résumé 日本語',
  ])
    expect(await shell(shellQuote(text))).toBe(text);
});

test('anything that would act as a key at a prompt is written out', () => {
  expect(shellQuote('a\nb')).toBe("$'a\\x0ab'");
  expect(shellQuote('stop\u0003')).toBe("$'stop\\x03'");
  expect(shellQuote("it's\t\\")).toBe("$'it\\'s\\x09\\\\'");

  // eslint-disable-next-line no-control-regex -- Checking none of them got through.
  expect(shellQuote('a\u0015b\u001b[A\r\u007f')).not.toMatch(/[\u0000-\u001f\u007f]/);
});

test('what needs no quoting stays easy to read and to run again', () => {
  expect(shellQuote('./src/a.test.ts')).toBe('./src/a.test.ts');
});

const name = (parts: string[], group = false): TestName => ({ parts, group });

test('a name becomes a pattern that only fits that test', () => {
  expect(namePattern([name(['adds (a+b)?'])])).toBe('adds \\(a\\+b\\)\\?$');
  expect(namePattern([name(['outer'], true), name(['inner'])])).toBe('outer inner$');
  expect(namePattern([name(['outer'], true)])).toBe('outer');
  expect(namePattern([name(['adds ', '*', ' up'])])).toBe('adds .* up$');
});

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

test('bun runs a Bun project, from what its lockfile and scripts say', async () => {
  expect(await command({ 'bun.lock': '', 'package.json': '{}', [TEST]: '' }, TEST)).toBe(
    "bun test './src/a b.test.ts'",
  );
  expect(await command({ 'bun.lock': '', 'package.json': '{}', [TEST]: '' }, TEST, NAMES)).toBe(
    "bun test './src/a b.test.ts' -t 'it'\\''s$'",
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

  expect(vitest).toBe("pnpm exec vitest run a.test.ts -t 'it'\\''s$'");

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

  // The Bun lockfile doesn't stop a project using another runner.
  expect(
    await command(
      { 'bun.lock': '', 'package.json': '{}', 'jest.config.js': '', 'a.test.ts': '' },
      'a.test.ts',
    ),
  ).toBe('bunx jest --runTestsByPath a.test.ts');
});

test('a package further in runs from its own folder, in a subshell so it runs again', async () => {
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
  ).toBe("(cd 'packages/it'\\''s' && bun test ./x.test.ts)");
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
  expect(packageScripts('{"scripts":{"build":"x","test:unit":"y","bad":3}}')).toEqual([
    'build',
    'test:unit',
  ]);
  expect(packageScripts('not json')).toEqual([]);
  expect(packageScripts('{"scripts":[]}')).toEqual([]);

  expect(
    makeTargets(
      'VAR := 1\nOTHER = 2\n.PHONY: all\nall: build\n\techo hi\nbuild:\n%.o: %.c\nall: more\n',
    ),
  ).toEqual(['all', 'build']);

  expect(
    justRecipes('set shell := ["sh"]\nalias b := build\nbuild:\n  go\n@test name="x":\n_hidden:\n'),
  ).toEqual(['build', 'test']);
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

test('the tasks on offer are from this file’s folder up to the project’s', () => {
  const files = new Set(['package.json', 'Makefile', 'a/justfile', 'a/b/c.ts', 'other/Makefile']);

  expect(taskFiles(files, 'a/b/c.ts')).toEqual(['a/justfile', 'package.json', 'Makefile']);
  expect(taskFiles(files, undefined)).toEqual(['package.json', 'Makefile']);
});
