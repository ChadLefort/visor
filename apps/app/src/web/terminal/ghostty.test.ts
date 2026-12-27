/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { renderHook } from '@testing-library/react';
import { useCommands } from '@visor/ui/commands/registry';
import { X } from 'lucide-react';

import { ghostty, lastTerminal, openTerminal } from './ghostty.fixture';

test('a shortcut pressed in a terminal runs there alone, not again when the page hears the key', () => {
  let ran = 0;

  renderHook(() =>
    useCommands([
      {
        id: 'panes.close',
        label: 'Close pane',
        icon: X,
        keys: 'panes.close',
        early: true,
        run: () => {
          ran += 1;
        },
      },
    ]),
  );
  openTerminal(ghostty, document.createElement('div'), {});

  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init });

    return { kept: lastTerminal()?.onKey(event), prevented: event.defaultPrevented };
  };

  const shortcut = { key: 'D', code: 'KeyD', ctrlKey: true, shiftKey: true };

  expect(press(shortcut)).toEqual({ kept: false, prevented: true });
  expect(press({ key: 'c', code: 'KeyC', ctrlKey: true })).toEqual({
    kept: true,
    prevented: false,
  });
  expect(press({ ...shortcut, repeat: true })).toEqual({ kept: false, prevented: true });
  expect(ran).toBe(1);
});
