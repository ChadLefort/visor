/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { cleanup, render } from '@testing-library/react';

import { TypedText } from './TypedText';

const line = () => document.querySelector('.typed-text');

test('a greeting types out the first time it shows, then stands still', () => {
  render(<TypedText text="Evening, Chell" once="test-greeting" />);

  expect(line()?.classList.contains('typed-text-still')).toBe(false);

  cleanup();
  render(<TypedText text="Evening, Chell" once="test-greeting" />);

  expect(line()?.classList.contains('typed-text-still')).toBe(true);
});

test('a line without a name types out every time', () => {
  render(<TypedText text="Visor" />);
  cleanup();
  render(<TypedText text="Visor" />);

  expect(line()?.classList.contains('typed-text-still')).toBe(false);
});
