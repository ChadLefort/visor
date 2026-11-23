import { expect, it } from 'bun:test';

import { commitCandidates } from './commit-ids';

it('finds the words a text may name commits by, once each, and leaves numbers and hex words', () => {
  expect(
    commitCandidates(
      'See 81458c8, then 81458c8 again and 64fc19908182b6ae696affffef42e67b3cab62a9. Not 2026112, deadbee, x81458c8, TEST-81458c8 or 81458c8f0g.',
    ),
  ).toEqual(['81458c8', '64fc19908182b6ae696affffef42e67b3cab62a9']);
});

it('takes 7 to 40 digits and nothing shorter or longer', () => {
  expect(commitCandidates('a1b2c3 a1b2c3d')).toEqual(['a1b2c3d']);
  expect(commitCandidates(`a1${'0'.repeat(39)}`)).toEqual([]);
});
