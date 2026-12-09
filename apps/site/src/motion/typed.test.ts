import { expect, test } from 'bun:test';

import { typedText, typingTime } from './typed';

test('a line types a letter per step and stops at its end', () => {
  expect(typedText('Visor', 0)).toBe('');
  expect(typedText('Visor', typingTime('Visor') / 2)).toBe('Vi');
  expect(typedText('Visor', 10)).toBe('Visor');
  expect(typedText('Visor', -1)).toBe('');
});

test('typing time is the letters at the shared pace', () => {
  expect(typingTime('Visor')).toBeCloseTo(5 * typingTime('V'));
});
