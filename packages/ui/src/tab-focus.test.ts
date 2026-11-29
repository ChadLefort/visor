import { expect, it } from 'bun:test';

import { trackTabFocus } from './tab-focus';

const fixture = () => {
  const attributes = new Set<string>();

  const html = {
    toggleAttribute: (name: string, force: boolean) => {
      if (force) attributes.add(name);
      else attributes.delete(name);
    },
    removeAttribute: (name: string) => attributes.delete(name),
  };

  const root = Object.assign(new EventTarget(), { documentElement: html });

  const fire = (type: string, init: Partial<KeyboardEventInit> = {}) =>
    root.dispatchEvent(Object.assign(new Event(type), init));

  const dispose = trackTabFocus(root as unknown as Document);

  return { tabbed: () => attributes.has('data-tab-focus'), fire, dispose };
};

it('marks focus that Tab moved and nothing else', () => {
  const { tabbed, fire, dispose } = fixture();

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
  dispose();
  expect(tabbed()).toBe(false);
  fire('keydown', { key: 'Tab' });
  fire('focusin');
  expect(tabbed()).toBe(false);
});
