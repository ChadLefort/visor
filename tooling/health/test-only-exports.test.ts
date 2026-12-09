import { expect, test } from 'bun:test';

import { formatTestOnlyExports, testOnlyExports } from './test-only-exports';

const finding = (path: string, line: number, name: string, typeOnly = false) => ({
  path,
  line,
  export_name: name,
  is_type_only: typeOnly,
});

const report = (findings: ReturnType<typeof finding>[]) =>
  JSON.stringify({
    unused_exports: findings.filter(({ is_type_only }) => !is_type_only),
    unused_types: findings.filter(({ is_type_only }) => is_type_only),
  });

test('reports what production code leaves unused and leaves what nothing uses to dead code', () => {
  const unused = finding('src/a.ts', 3, 'neverImported');
  const testOnly = finding('src/b.ts', 9, 'resetForTests');
  const named = finding('src/b.ts', 2, 'Options', true);

  const exports = testOnlyExports(report([unused, testOnly, named]), report([unused]));

  expect(exports).toEqual([named, testOnly]);
  expect(formatTestOnlyExports(exports)).toContain(
    '  src/b.ts:2  Options\n  src/b.ts:9  resetForTests\n',
  );
});

test('names the type rule only when a type is listed', () => {
  const values = formatTestOnlyExports([finding('src/b.ts', 9, 'resetForTests')]);
  const types = formatTestOnlyExports([finding('src/b.ts', 2, 'Options', true)]);

  expect(values).toStartWith('1 export is used only by tests, fixtures, stories or benches:');
  expect(values).not.toContain('A type');
  expect(types).toContain('A type nothing else imports');
});
