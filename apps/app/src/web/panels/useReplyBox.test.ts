/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, renderHook } from '@testing-library/react';

import { useReplyBox } from './useReplyBox';

const quoted = (written: string) => {
  const { result } = renderHook(() => useReplyBox('visor/visor#1'));

  act(() => result.current.setBody(written));
  act(() => result.current.quote('> Hi\n\n'));

  return result.current.body;
};

test('a quote goes after what is already written, a blank line apart', () => {
  expect(quoted('')).toBe('> Hi\n\n');
  expect(quoted('  \n')).toBe('> Hi\n\n');
  expect(quoted('Thanks!\n')).toBe('Thanks!\n\n> Hi\n\n');
});

test('a half-written reply is still there after its page closes, on that page alone', () => {
  const written = renderHook(() => useReplyBox('visor/visor#2'));

  act(() => written.result.current.setBody('Nearly done'));
  written.unmount();

  const body = (about: string) => renderHook(() => useReplyBox(about)).result.current.body;

  expect(body('visor/visor#2')).toBe('Nearly done');
  expect(body('visor/visor#3')).toBe('');
});
