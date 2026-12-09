/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';

import { useTabFocus } from './tab-focus';

const fire = (type: string, init: Partial<KeyboardEventInit> = {}) =>
  document.dispatchEvent(Object.assign(new Event(type), init));

const tabbed = () => document.documentElement.hasAttribute('data-tab-focus');

it('marks focus that Tab moved and nothing else', () => {
  const { unmount } = renderHook(() => useTabFocus());

  fire('keydown', { key: 'Tab' });
  fire('focusin');
  expect(tabbed()).toBe(true);

  fire('keyup', { key: 'Tab' });
  fire('keydown', { key: 'a' });
  expect(tabbed()).toBe(true);

  fire('keydown', { key: 'Enter' });
  fire('focusin');
  expect(tabbed()).toBe(false);

  fire('keydown', { key: 'Tab', shiftKey: true });
  fire('focusin');
  expect(tabbed()).toBe(true);

  fire('pointerdown');
  expect(tabbed()).toBe(false);
  fire('focusin');
  expect(tabbed()).toBe(false);

  fire('keydown', { key: 'Tab' });
  fire('keyup', { key: 'Tab' });
  fire('focusin');
  expect(tabbed()).toBe(false);

  fire('keydown', { key: 'Tab', ctrlKey: true });
  fire('focusin');
  expect(tabbed()).toBe(false);

  fire('keydown', { key: 'Tab' });
  fire('focusin');
  unmount();
  expect(tabbed()).toBe(false);
  fire('keydown', { key: 'Tab' });
  fire('focusin');
  expect(tabbed()).toBe(false);
});
