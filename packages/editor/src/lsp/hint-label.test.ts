import { expect, test } from 'bun:test';

import { hintLabel } from './hint-label';

test('a long type is cut short in its hint, and a plain label stays as it is', () => {
  expect(hintLabel({ label: 'plain:' })).toBe('plain:');

  const long = hintLabel({ label: [{ value: ': ' }, { value: 'x'.repeat(200) }] });

  expect(long.length).toBe(60);
  expect(long.endsWith('…')).toBe(true);
});
