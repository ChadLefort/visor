/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, renderHook } from '@testing-library/react';

import { useHostTheme } from './phone-host';
import { recordingPhone } from './phone-host.fixture';

test("a hosted page wears its address's theme until the app picks another", () => {
  const { win, host } = recordingPhone();
  const hook = renderHook((asked?: string) => useHostTheme(asked), { initialProps: 'one-dark' });

  host.serve({});
  hook.rerender(undefined);

  expect(hook.result.current).toBe('one-dark');

  act(() => {
    win.visorPhone?.theme?.('github-light');
  });

  expect(hook.result.current).toBe('github-light');
  expect(() => win.visorPhone?.theme?.('')).toThrow();
});
