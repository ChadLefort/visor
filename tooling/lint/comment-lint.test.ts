import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { gitIn, inCheckout, lintResult, writeFiles } from './checkout.fixture';
import { runCommentLint } from './comment-lint';

const HINT = {
  comment: 'Default to removing the comment, not suppressing this rule.',
  bareMarker: 'marker needs a reason after " -- "',
  splitDoc: 'splits one doc comment in two',
  findingNote: 'A "Finding:" note in a test goes stale',
  bareComplexityIgnore: 'A fallow complexity ignore needs a reason',
};

const reported = (output: string) =>
  output
    .split('\n')
    .filter((line) => /^ {2}\S+:\d+ {2}/.test(line))
    .map((line) => line.trim());

const lint = async (cwd: string, options?: { base: string }) => {
  const { code, output } = await lintResult(() => runCommentLint(cwd, options));

  return { code, output, reported: reported(output) };
};

const commitAll = (cwd: string, message: string) => {
  gitIn(cwd, ['add', '--all']);
  gitIn(cwd, ['commit', '--allow-empty', '--no-verify', '--quiet', '-m', message]);
};

const lintChange = (after: Record<string, string>, before: Record<string, string> = {}) =>
  inCheckout(before, (cwd) => {
    commitAll(cwd, 'before');
    writeFiles(cwd, after);
    gitIn(cwd, ['add', '--all']);

    return lint(cwd, { base: 'HEAD' });
  });

const lintNew = (file: string, lines: string[]) => lintChange({ [file]: lines.join('\n') });

const lintAdding = (file: string, lines: string[], added: number[]) =>
  lintChange(
    { [file]: lines.join('\n') },
    { [file]: lines.filter((_, index) => !added.includes(index + 1)).join('\n') },
  );

test('flags new comments in TS/TSX while skipping URLs, regexes, directives and empty catches', async () => {
  const { code, output, reported } = await lintNew('apps/app/src/example.tsx', [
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
  ]);

  expect(code).toBe(1);
  expect(reported).toEqual([
    'apps/app/src/example.tsx:11  // sort first so binary search works',
    'apps/app/src/example.tsx:14  // trailing eof comment',
  ]);
  expect(output).toContain(HINT.comment);
  expect(output).toContain('// oxlint-disable-next-line visor/comments');
  expect(output).toContain('Found 2 new comments that visor/comments does not allow.');
});

test('allows comments under an oxlint disable directive for the rule, inline or in JSX', async () => {
  const lines = [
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
  ];

  expect(await lintNew('apps/app/src/example.tsx', lines)).toEqual({
    code: 0,
    output: '',
    reported: [],
  });
});

test('flags comments under a directive for another rule or after the region ends', async () => {
  const { reported } = await lintNew('apps/app/src/build/example.ts', [
    '// oxlint-disable-next-line no-console',
    '// Not covered by the directive above.',
    'export const a = 1;',
    '/* oxlint-disable visor/comments -- vendored notes */',
    'export const b = 2;',
    '/* oxlint-enable visor/comments */',
    '// After the region.',
    'export const c = 3;',
  ]);

  expect(reported).toEqual([
    'apps/app/src/build/example.ts:2  // Not covered by the directive above.',
    'apps/app/src/build/example.ts:7  // After the region.',
  ]);
});

test('reads CSS block comments and skips slashes in strings and URLs', async () => {
  const { reported } = await lintNew('apps/frame/src/example.css', [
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
  ]);

  expect(reported).toEqual(['apps/frame/src/example.css:9  /* restates the rule */']);
});

test('handles Swift and Kotlin strings, raw strings, directives and nested block comments', async () => {
  const swift = await lintNew('apps/ios/Visor/Example.swift', [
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
  ]);

  expect(swift.reported).toEqual([
    'apps/ios/Visor/Example.swift:9  /* outer /* nested */ still comment */',
  ]);

  const kotlin = await lintNew('apps/frame/android/Example.kt', [
    "val slash = '/'",
    'val raw = """// not a comment"""',
    '// restates the next line',
    'val n = 1',
  ]);

  expect(kotlin.reported).toEqual(['apps/frame/android/Example.kt:3  // restates the next line']);
});

test('a marker needs a reason once it or the comment it keeps is added', async () => {
  const file = 'apps/app/src/example.ts';

  const lines = [
    '// oxlint-disable-next-line visor/comments',
    '// The proxy drops websockets, so we poll.',
    'export const poll = true;',
    '// oxlint-disable-next-line visor/comments -- the proxy in front of the app',
    '// The proxy drops websockets, so we poll twice.',
    'export const again = true;',
  ];

  const keptAdded = await lintAdding(file, lines, [2]);

  expect(keptAdded.reported).toEqual([`${file}:1  // oxlint-disable-next-line visor/comments`]);
  expect(keptAdded.output).toContain(HINT.bareMarker);
  expect((await lintAdding(file, lines, [1])).reported).toHaveLength(1);
  expect((await lintAdding(file, lines, [3, 4, 5])).reported).toEqual([]);
});

test('flags a marker that splits a /// doc comment, whichever part is added', async () => {
  const file = 'apps/ios/VisorUITests/PerformanceTests.swift';

  const lines = [
    '/// How snappy the app feels, in the metrics the bench',
    '// oxlint-disable-next-line visor/comments -- XCTest metrics',
    '/// reads from the result bundle.',
    'final class PerformanceTests {}',
  ];

  const split = `${file}:2  // oxlint-disable-next-line visor/comments -- XCTest metrics`;
  const whole = await lintNew(file, lines);

  expect(whole.reported).toEqual([split]);
  expect(whole.output).toContain(HINT.splitDoc);
  expect((await lintAdding(file, lines, [3])).reported).toEqual([split]);
  expect((await lintAdding(file, lines, [4])).reported).toEqual([]);
});

test('flags a Finding: note in a test file even under a marker, and nowhere else', async () => {
  const lines = [
    '// oxlint-disable-next-line visor/comments -- the bug this guards',
    '// Finding: a read-only stage refuses plain reads.',
    "test('a read-only stage runs plain reads', () => {});",
  ];

  for (const file of [
    'apps/app/src/server/workflow/guard.test.ts',
    'packages/apple/VisorKit/Tests/VisorKitTests/GuardTests.swift',
  ]) {
    const { output, reported } = await lintNew(
      file,
      lines.map((line) => line.replaceAll("'", '"')),
    );

    expect(reported).toEqual([`${file}:2  // Finding: a read-only stage refuses plain reads.`]);
    expect(output).toContain(HINT.findingNote);
  }

  expect((await lintNew('apps/app/src/server/workflow/guard.ts', lines)).reported).toEqual([]);
});

test('flags a fallow complexity ignore without a reason', async () => {
  const { output, reported } = await lintNew('packages/cli-shared/src/example.tsx', [
    '// fallow-ignore-next-line complexity',
    'export const a = () => 1;',
    "// fallow-ignore-next-line complexity -- Ink's useInput hands every key to one callback.",
    'export const b = () => 2;',
    '// fallow-ignore-next-line unused-export',
    'export const c = 3;',
  ]);

  expect(reported).toEqual([
    'packages/cli-shared/src/example.tsx:1  // fallow-ignore-next-line complexity',
  ]);
  expect(output).toContain(HINT.bareComplexityIgnore);
});

test('skips generated files and ignored paths', async () => {
  const { reported } = await lintChange({
    'packages/shared/src/gen.ts':
      "// Generated by tooling/example.ts. Don't edit.\n// extra comment\nexport const x = 1;\n",
    'apps/app/src/server/database/migrations/embedded.ts': '// comment\nexport {};\n',
  });

  expect(reported).toEqual([]);
});

test('only reports comments on added lines in a git diff while leaving existing comments alone', async () => {
  const before = {
    'existing.ts': ['// Existing audited comment from earlier.', 'export const a = 1;', ''].join(
      '\n',
    ),
  };

  const violations = await inCheckout(before, (cwd) => {
    commitAll(cwd, 'initial');
    writeFiles(cwd, {
      'existing.ts': [
        '// Existing audited comment from earlier.',
        'export const a = 1;',
        '// Newly added redundant comment.',
        'export const b = 2;',
        '',
      ].join('\n'),
      'brand-new.swift': ['// New comment in untracked file', 'let v = 1', ''].join('\n'),
    });

    return lint(cwd);
  });

  expect(violations.reported).toEqual([
    'existing.ts:3  // Newly added redundant comment.',
    'brand-new.swift:1  // New comment in untracked file',
  ]);
});

test('checks what is committed but not in origin/main yet', async () => {
  const { reported } = await inCheckout(
    { 'a.ts': '// Already pushed.\nexport const a = 1;\n' },
    (cwd) => {
      commitAll(cwd, 'pushed');
      gitIn(cwd, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      writeFiles(cwd, { 'b.ts': '// Committed without a reason.\nexport const b = 1;\n' });
      commitAll(cwd, 'not pushed');

      return lint(cwd);
    },
  );

  expect(reported).toEqual(['b.ts:1  // Committed without a reason.']);
});

test('leaves re-indented lines alone and numbers added lines across hunks', async () => {
  const { reported } = await lintChange(
    {
      'foo.ts': [
        'export const check = (ok: boolean) => {',
        '  if (ok) {',
        '    // genuinely new comment',
        '    return 0;',
        '  }',
        '  // existing context comment',
        '  const a = 1;',
        '    // reindented existing comment',
        '  return a;',
        '};',
      ].join('\n'),
    },
    {
      'foo.ts': [
        'export const check = (ok: boolean) => {',
        '  if (ok) return 0;',
        '  // existing context comment',
        '  const a = 1;',
        '  // reindented existing comment',
        '  return a;',
        '};',
      ].join('\n'),
    },
  );

  expect(reported).toEqual(['foo.ts:3  // genuinely new comment']);
});

test('treats a line moved to another file as unchanged', async () => {
  const { reported } = await lintChange(
    {
      'old.ts': 'export const b = 2;\n',
      'new.ts': [
        '// Bun drops the socket when the peer half-closes.',
        'export const a = 1;',
        '// genuinely new comment',
        'export const c = 3;',
      ].join('\n'),
    },
    {
      'old.ts': '// Bun drops the socket when the peer half-closes.\nexport const a = 1;\n',
    },
  );

  expect(reported).toEqual(['new.ts:3  // genuinely new comment']);
});

test('treats a comment whose only change is a moved path as unchanged', async () => {
  const { reported } = await lintChange(
    {
      'Port.swift': [
        '/// Port of `packages/frame-shared/src/layout/cards.ts`, tested against its fixtures.',
        '/// Mirrors `@visor/shared/sites/sites` and its cases.',
        'struct Port {}',
      ].join('\n'),
    },
    {
      'Port.swift': [
        '/// Port of `packages/shared/src/frame-cards.ts`, tested against its fixtures.',
        '/// Mirrors `@visor/shared/sites`.',
        'struct Port {}',
      ].join('\n'),
    },
  );

  expect(reported).toEqual([
    'Port.swift:2  /// Port of `packages/frame-shared/src/layout/cards.ts`, tested against its fixtures.',
  ]);
});

test('checks the pushed commits on a GitHub push', async () => {
  const saved = ['GITHUB_EVENT_NAME', 'GITHUB_EVENT_PATH'].map(
    (key) => [key, process.env[key]] as const,
  );

  try {
    const violations = await inCheckout({ 'a.ts': 'export const a = 1;\n' }, (cwd) => {
      commitAll(cwd, 'first');

      const before = gitIn(cwd, ['rev-parse', 'HEAD']).trim();

      writeFiles(cwd, { 'a.ts': '// Pushed without a reason.\nexport const a = 1;\n' });
      commitAll(cwd, 'second');
      writeFiles(cwd, { 'event.json': JSON.stringify({ before }) });
      process.env.GITHUB_EVENT_NAME = 'push';
      process.env.GITHUB_EVENT_PATH = join(cwd, 'event.json');

      return lint(cwd);
    });

    expect(violations.reported).toEqual(['a.ts:1  // Pushed without a reason.']);
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});
