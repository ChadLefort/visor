import { expect, test } from 'bun:test';

import { BrowserPartitionSchema, LINKED_PARTITION } from './browser-partition';

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

const LINKED = 'persist:visor-linked-0123456789abcdef-fedcba9876543210';

test('linked partitions are the only names LINKED_PARTITION matches', () => {
  expect(LINKED_PARTITION.exec(LINKED)?.slice(1)).toEqual(['0123456789abcdef', 'fedcba9876543210']);
  expect(accepts(BrowserPartitionSchema, LINKED)).toBe(true);

  for (const name of [
    'persist:visor-_general',
    'persist:visor-_project-0123456789abcdef',
    'persist:visor-linked',
    'persist:visor-ap-1234',
    'persist:visor-linked-0123456789ABCDEF-fedcba9876543210',
    `${LINKED}0`,
  ]) {
    expect(LINKED_PARTITION.test(name)).toBe(false);
  }
});
