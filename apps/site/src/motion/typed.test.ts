import { expect, test } from 'bun:test';

import { TYPE_STEP, typedText, typingTime } from './typed';

test('a line types a letter per step and stops at its end', () => {
  expect(typedText('Visor', 0)).toBe('');
  expect(typedText('Visor', TYPE_STEP * 2.5)).toBe('Vi');
  expect(typedText('Visor', 10)).toBe('Visor');
  expect(typedText('Visor', -1)).toBe('');
});

test('typing time is the letters at the shared pace', () => {
  expect(typingTime('Visor')).toBeCloseTo(5 * TYPE_STEP);
});
