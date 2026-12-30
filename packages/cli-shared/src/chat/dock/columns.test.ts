import { expect, test } from 'bun:test';

import { columnWidths, inColumn } from './columns';

test('lines columns up, and drops the last ones when the window has no room for them', () => {
  const rows = [
    ['Worker 1', 'Reviewer', 'Claude Opus 5.6 high', 'Every place that redirects'],
    ['Worker 2', 'Tester', 'GPT-6 Astra high', ''],
  ];

  expect(columnWidths(rows, 100)).toHaveLength(4);
  expect(columnWidths(rows, 60)).toHaveLength(3);
  expect(columnWidths(rows, 10)).toHaveLength(2);
});

test('leaves a row with fewer cells out of the column its last one runs through', () => {
  const request = ['Request', 'Check the login redirect fix for anything we missed'];

  expect(columnWidths([request, ['Worker 1', 'Reviewer', 'GPT-6 Astra']], 100)).toEqual(
    columnWidths(
      [
        ['Request', ''],
        ['Worker 1', 'Reviewer', 'GPT-6 Astra'],
      ],
      100,
    ),
  );
});

test('cuts a cell so the next column still starts where the others do', () => {
  const [width = 0] = columnWidths(
    [['A title much longer than any column is allowed to be', 'x']],
    100,
  );

  expect(inColumn('A title much longer than any column is allowed to be', width)).toHaveLength(
    width,
  );
  expect(inColumn('Short', width)).toHaveLength(width);
  expect(Bun.stringWidth(inColumn('ログイン後のリダイレクト'.repeat(4), width))).toBe(width);
});
