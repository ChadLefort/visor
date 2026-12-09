/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, renderHook } from '@testing-library/react';

import { useReplyBox } from './useReplyBox';

const quoted = (written: string) => {
  const { result } = renderHook(() => useReplyBox());

  act(() => result.current.setBody(written));
  act(() => result.current.quote('> Hi\n\n'));

  return result.current.body;
};

test('a quote goes after what is already written, a blank line apart', () => {
  expect(quoted('')).toBe('> Hi\n\n');
  expect(quoted('  \n')).toBe('> Hi\n\n');
  expect(quoted('Thanks!\n')).toBe('Thanks!\n\n> Hi\n\n');
});
