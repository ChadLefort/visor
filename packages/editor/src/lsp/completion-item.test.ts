import { expect, test } from 'bun:test';

import { describeItem } from './completion-item';

test('a suggestion’s signature is code, and an auto-import’s detail is a sentence', () => {
  expect(
    describeItem({
      label: 'max',
      detail: 'max(a: number): number',
      documentation: { kind: 'markdown', value: 'The larger one.' },
    }),
  ).toBe('```\nmax(a: number): number\n```\n\nThe larger one.');

  expect(
    describeItem({
      label: 'three',
      detail: 'Add import from "./other"',
      data: { autoImport: {} },
    }),
  ).toBe('Add import from "./other"');

  expect(describeItem({ label: 'plain' })).toBe('');
});
