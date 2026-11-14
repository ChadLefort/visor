import { expect, it } from 'bun:test';

import { toIstanbul } from './lcov-istanbul';

const source = `export const ran = (value: number) => {
  return value + 1;
};

export function skipped() {
  return 2;
}
`;

const lcov = ['SF:src/sample.ts', 'DA:1,3', 'DA:2,3', 'DA:5,1', 'DA:6,0', 'end_of_record', ''].join(
  '\n',
);

it('turns Bun line hits into the statements and functions Fallow scores', async () => {
  const map = await toIstanbul(lcov, '/repo', (path) =>
    path === 'src/sample.ts' ? source : undefined,
  );

  const file = map['/repo/src/sample.ts'];

  expect(Object.values(file?.fnMap ?? {}).map(({ name, line }) => [name, line])).toEqual([
    ['ran', 1],
    ['skipped', 5],
  ]);
  // `skipped` was declared, so line 5 ran, but its body never did.
  expect(file?.f).toEqual({ '0': 3, '1': 0 });
  expect(file?.s).toEqual({ '1': 3, '2': 3, '5': 1, '6': 0 });
  expect(file?.statementMap['2']).toEqual({
    start: { line: 2, column: 0 },
    end: { line: 2, column: 19 },
  });
});

it('counts calls from lcov function records when the report has them', async () => {
  const records = [
    'SF:src/sample.ts',
    'FN:1,ran',
    'FN:5,7,skipped',
    'FNDA:2,ran',
    'FNDA:0,skipped',
    'DA:1,3',
    'DA:2,3',
    'DA:5,1',
    'DA:6,1',
    'end_of_record',
    '',
  ].join('\n');

  const map = await toIstanbul(records, '/repo', () => source);

  expect(map['/repo/src/sample.ts']?.f).toEqual({ '0': 2, '1': 0 });
});

it('never counts a call from the line a function is declared on', async () => {
  const declared = `export const later = () => {
  return 1;
};
export const short = () => 1;
`;

  const map = await toIstanbul(
    ['SF:src/declared.ts', 'DA:1,1', 'DA:2,0', 'DA:4,1', 'end_of_record'].join('\n'),
    '/repo',
    () => declared,
  );

  expect(map['/repo/src/declared.ts']?.f).toEqual({ '0': 0, '1': 0 });
});

it('skips files that are no longer on disk', async () => {
  expect(await toIstanbul(lcov, '/repo', () => undefined)).toEqual({});
});
