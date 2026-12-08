import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CommentViolation } from './comment-lint';
import {
  checkChangedComments,
  checkFileComments,
  formatViolations,
  parseAddedLines,
} from './comment-lint';

const gitIn = (cwd: string, args: string[]) => {
  const result = Bun.spawnSync(['git', '-C', cwd, ...args], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });

  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
  }
};

test('flags new comments in TS/TSX while skipping URLs, regexes, directives and empty catches', async () => {
  const source = [
    'const url = "https://example.com//path";',
    String.raw`const re = /foo\/\/bar/;`,
    'export const View = () => <div>https://visor.example</div>;',
    '// oxlint-disable-next-line no-console -- needed for smoke check',
    'console.log(url, re);',
    'try {',
    '  JSON.parse("{}");',
    '} catch {',
    '  // Ignore malformed input so the fallback stays.',
    '}',
    '// sort first so binary search works',
    'const list = [1, 2];',
    'export const out = list;',
    '// trailing eof comment',
  ].join('\n');

  const violations = await checkFileComments('apps/app/src/example.tsx', source, null);

  expect(violations).toEqual([
    {
      file: 'apps/app/src/example.tsx',
      line: 11,
      snippet: '// sort first so binary search works',
      kind: 'comment',
    },
    {
      file: 'apps/app/src/example.tsx',
      line: 14,
      snippet: '// trailing eof comment',
      kind: 'comment',
    },
  ]);
});

test('allows comments under an oxlint disable directive for the rule, inline or in JSX', async () => {
  const source = [
    '// oxlint-disable-next-line visor/comments -- the proxy in front of the app',
    '// The proxy drops websockets, so we poll.',
    '// Second line of the same contiguous block.',
    'export const poll = true;',
    '',
    '// oxlint-disable-next-line no-console, visor/comments -- Safari clips sheets without this inset.',
    'export const inset = 12;',
    '',
    '/* eslint-disable-next-line visor/comments -- a library contract */',
    '/** Multi-line doc comment that is explicitly kept. */',
    'export const kept = 1;',
    '',
    'export const C = () => (',
    '  <div>',
    '    {/* oxlint-disable-next-line visor/comments -- a platform quirk */}',
    '    {/* Kept JSX comment. */}',
    '  </div>',
    ');',
    '',
    '/* oxlint-disable visor/comments -- vendored notes */',
    '// Kept inside a disabled region.',
    'export const region = 1;',
    '/* oxlint-enable visor/comments */',
    '// fallow-ignore-next-line unused-export',
    'export const unused = 1;',
  ].join('\n');

  expect(await checkFileComments('apps/app/src/example.tsx', source, null)).toEqual([]);
});

test('flags comments under a directive for another rule or after the region ends', async () => {
  const source = [
    '// oxlint-disable-next-line no-console',
    '// Not covered by the directive above.',
    'export const a = 1;',
    '/* oxlint-disable visor/comments -- vendored notes */',
    'export const b = 2;',
    '/* oxlint-enable visor/comments */',
    '// After the region.',
    'export const c = 3;',
  ].join('\n');

  expect(await checkFileComments('apps/app/src/build/example.ts', source, null)).toEqual([
    {
      file: 'apps/app/src/build/example.ts',
      line: 2,
      snippet: '// Not covered by the directive above.',
      kind: 'comment',
    },
    {
      file: 'apps/app/src/build/example.ts',
      line: 7,
      snippet: '// After the region.',
      kind: 'comment',
    },
  ]);
});

test('reads CSS block comments and skips slashes in strings and URLs', async () => {
  const css = [
    '.a {',
    '  background: url(https://example.com//image.png);',
    "  content: '/* not a comment */';",
    '}',
    '/* oxlint-disable-next-line visor/comments -- Chrome 106 */',
    '/* WebView 106 has no ::backdrop. */',
    '/* stylelint-disable-next-line */',
    '.b {',
    '  /* restates the rule */',
    '  color: red;',
    '}',
  ].join('\n');

  expect(await checkFileComments('apps/frame/src/example.css', css, null)).toEqual([
    {
      file: 'apps/frame/src/example.css',
      line: 9,
      snippet: '/* restates the rule */',
      kind: 'comment',
    },
  ]);
});

test('handles Swift and Kotlin strings, raw strings, directives and nested block comments', async () => {
  const swift = [
    'let a = "https://example.com//not-a-comment"',
    'let b = #"/* also not a comment */"#',
    'let c = """',
    '// inside multiline string',
    '"""',
    '// MARK: - Section',
    '// swiftlint:disable:next force_unwrapping - guaranteed by fixture',
    'let x = a!',
    '/* outer /* nested */ still comment */',
    '// oxlint-disable-next-line visor/comments -- UIKit behavior',
    '/// Kept doc comment.',
    'let y = 1',
  ].join('\n');

  expect(await checkFileComments('apps/ios/Visor/Example.swift', swift, null)).toEqual([
    {
      file: 'apps/ios/Visor/Example.swift',
      line: 9,
      snippet: '/* outer /* nested */ still comment */',
      kind: 'comment',
    },
  ]);

  const kotlin = [
    "val slash = '/'",
    'val raw = """// not a comment"""',
    '// restates the next line',
    'val n = 1',
  ].join('\n');

  expect(await checkFileComments('apps/frame/android/Example.kt', kotlin, null)).toEqual([
    {
      file: 'apps/frame/android/Example.kt',
      line: 3,
      snippet: '// restates the next line',
      kind: 'comment',
    },
  ]);
});

test('a marker needs a reason once it or the comment it keeps is added', async () => {
  const source = [
    '// oxlint-disable-next-line visor/comments',
    '// The proxy drops websockets, so we poll.',
    'export const poll = true;',
    '// oxlint-disable-next-line visor/comments -- the proxy in front of the app',
    '// The proxy drops websockets, so we poll twice.',
    'export const again = true;',
  ].join('\n');

  const check = (added: number[]) =>
    checkFileComments('apps/app/src/example.ts', source, new Set(added));

  expect(await check([2])).toEqual([
    {
      file: 'apps/app/src/example.ts',
      line: 1,
      snippet: '// oxlint-disable-next-line visor/comments',
      kind: 'bare-marker',
    },
  ]);
  expect(await check([1])).toHaveLength(1);
  expect(await check([3, 4, 5])).toEqual([]);
});

test('flags a marker that splits a /// doc comment, whichever part is added', async () => {
  const swift = [
    '/// How snappy the app feels, in the metrics the bench',
    '// oxlint-disable-next-line visor/comments -- XCTest metrics',
    '/// reads from the result bundle.',
    'final class PerformanceTests {}',
  ].join('\n');

  const split: CommentViolation = {
    file: 'apps/ios/VisorUITests/PerformanceTests.swift',
    line: 2,
    snippet: '// oxlint-disable-next-line visor/comments -- XCTest metrics',
    kind: 'split-doc',
  };

  const check = (added: number[] | null) =>
    checkFileComments(split.file, swift, added === null ? null : new Set(added));

  expect(await check(null)).toEqual([split]);
  expect(await check([3])).toEqual([split]);
  expect(await check([4])).toEqual([]);
  expect(formatViolations([split])).toContain('splits one doc comment in two');
});

test('flags a Finding: note in a test file even under a marker, and nowhere else', async () => {
  const source = [
    '// oxlint-disable-next-line visor/comments -- the bug this guards',
    '// Finding: a read-only stage refuses plain reads.',
    "test('a read-only stage runs plain reads', () => {});",
  ].join('\n');

  for (const file of [
    'apps/app/src/server/workflow/guard.test.ts',
    'apps/ios/VisorKit/Tests/VisorKitTests/GuardTests.swift',
  ]) {
    expect(await checkFileComments(file, source.replaceAll("'", '"'), null)).toEqual([
      {
        file,
        line: 2,
        snippet: '// Finding: a read-only stage refuses plain reads.',
        kind: 'finding-note',
      },
    ]);
  }

  expect(await checkFileComments('apps/app/src/server/workflow/guard.ts', source, null)).toEqual(
    [],
  );
});

test('flags a fallow complexity ignore without a reason', async () => {
  const source = [
    '// fallow-ignore-next-line complexity',
    'export const a = () => 1;',
    "// fallow-ignore-next-line complexity -- Ink's useInput hands every key to one callback.",
    'export const b = () => 2;',
    '// fallow-ignore-next-line unused-export',
    'export const c = 3;',
  ].join('\n');

  expect(await checkFileComments('packages/cli-shared/src/example.tsx', source, null)).toEqual([
    {
      file: 'packages/cli-shared/src/example.tsx',
      line: 1,
      snippet: '// fallow-ignore-next-line complexity',
      kind: 'bare-complexity-ignore',
    },
  ]);
});

test('skips generated files and ignored paths', async () => {
  const generated =
    "// Generated by tooling/example.ts. Don't edit.\n// extra comment\nexport const x = 1;\n";

  expect(await checkFileComments('packages/shared/src/gen.ts', generated, null)).toEqual([]);
  expect(
    await checkFileComments(
      'apps/app/src/server/database/migrations/embedded.ts',
      '// comment\nexport {};\n',
      null,
    ),
  ).toEqual([]);
});

test('only reports comments on added lines in a git diff while leaving existing comments alone', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comment-lint-'));

  try {
    gitIn(dir, ['init']);
    await writeFile(
      join(dir, 'existing.ts'),
      ['// Existing audited comment from earlier.', 'export const a = 1;', ''].join('\n'),
    );
    gitIn(dir, ['add', 'existing.ts']);
    gitIn(dir, ['commit', '-m', 'initial']);

    await writeFile(
      join(dir, 'existing.ts'),
      [
        '// Existing audited comment from earlier.',
        'export const a = 1;',
        '// Newly added redundant comment.',
        'export const b = 2;',
        '',
      ].join('\n'),
    );
    await writeFile(
      join(dir, 'brand-new.swift'),
      ['// New comment in untracked file', 'let v = 1', ''].join('\n'),
    );

    const violations = await checkChangedComments(dir);

    expect(violations).toEqual([
      {
        file: 'existing.ts',
        line: 3,
        snippet: '// Newly added redundant comment.',
        kind: 'comment',
      },
      {
        file: 'brand-new.swift',
        line: 1,
        snippet: '// New comment in untracked file',
        kind: 'comment',
      },
    ]);

    const output = formatViolations(violations);

    expect(output).toContain('// oxlint-disable-next-line visor/comments');
    expect(output).toContain('Found 2 new comments that visor/comments does not allow.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('parseAddedLines tracks context lines and ignores re-indented identical lines', () => {
  const diff = [
    'diff --git a/foo.ts b/foo.ts',
    '--- a/foo.ts',
    '+++ b/foo.ts',
    '@@ -10,4 +10,5 @@',
    '-if (ok) return;',
    '+if (ok) {',
    '+  return;',
    '+}',
    ' // existing context comment',
    '-  // reindented existing comment',
    '+    // reindented existing comment',
    '+// genuinely new comment',
  ].join('\n');

  expect([...(parseAddedLines(diff).get('foo.ts') ?? [])]).toEqual([10, 11, 12, 15]);
});

test('parseAddedLines treats a line moved to another file as unchanged', () => {
  const diff = [
    'diff --git a/old.ts b/old.ts',
    '--- a/old.ts',
    '+++ b/old.ts',
    '@@ -1,2 +1,0 @@',
    '-// Bun drops the socket when the peer half-closes.',
    '-export const a = 1;',
    'diff --git a/new.ts b/new.ts',
    '--- /dev/null',
    '+++ b/new.ts',
    '@@ -0,0 +1,3 @@',
    '+// Bun drops the socket when the peer half-closes.',
    '+export const a = 1;',
    '+// genuinely new comment',
  ].join('\n');

  expect([...(parseAddedLines(diff).get('new.ts') ?? [])]).toEqual([3]);
});

test('checks the pushed commits on a GitHub push', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comment-lint-push-'));

  const saved = ['GITHUB_EVENT_NAME', 'GITHUB_EVENT_PATH'].map(
    (key) => [key, process.env[key]] as const,
  );

  try {
    gitIn(dir, ['init']);
    await writeFile(join(dir, 'a.ts'), 'export const a = 1;\n');
    gitIn(dir, ['add', 'a.ts']);
    gitIn(dir, ['commit', '-m', 'first']);

    const before = Bun.spawnSync(['git', '-C', dir, 'rev-parse', 'HEAD']).stdout.toString().trim();

    await writeFile(join(dir, 'a.ts'), '// Pushed without a reason.\nexport const a = 1;\n');
    gitIn(dir, ['commit', '-am', 'second']);
    await writeFile(join(dir, 'event.json'), JSON.stringify({ before }));
    process.env.GITHUB_EVENT_NAME = 'push';
    process.env.GITHUB_EVENT_PATH = join(dir, 'event.json');

    expect(await checkChangedComments(dir)).toEqual([
      { file: 'a.ts', line: 1, snippet: '// Pushed without a reason.', kind: 'comment' },
    ]);
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }

    await rm(dir, { recursive: true, force: true });
  }
});

test('parseAddedLines treats a comment whose only change is a moved path as unchanged', () => {
  const diff = [
    'diff --git a/Port.swift b/Port.swift',
    '--- a/Port.swift',
    '+++ b/Port.swift',
    '@@ -1,2 +1,2 @@',
    '-/// Port of `packages/shared/src/frame-cards.ts`, tested against its fixtures.',
    '-/// Mirrors `@visor/shared/sites`.',
    '+/// Port of `packages/shared/src/frame/frame-cards.ts`, tested against its fixtures.',
    '+/// Mirrors `@visor/shared/sites/sites` and its cases.',
  ].join('\n');

  expect([...(parseAddedLines(diff).get('Port.swift') ?? [])]).toEqual([2]);
});
