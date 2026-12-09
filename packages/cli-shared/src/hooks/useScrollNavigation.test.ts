import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { act, createElement } from 'react';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

const label = (index: number) => `item-${String(index).padStart(2, '0')}`;

const items = Array.from({ length: 40 }, (_, index) => ({
  label: label(index + 1),
  value: label(index + 1),
}));

const mount = async () => {
  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(createElement(FuzzySelect, { items, onSelect: () => {} }), {
      width: 60,
      height: 20,
    });
  });
  cleanups.push(() => setup.renderer.destroy());

  return async (key = '', times = 1) => {
    for (let pressed = 0; key && pressed < times; pressed++) {
      act(() => setup.mockInput.pressKey(key));
    }

    // oxlint-disable-next-line visor/test-sleeps -- a turn of the event loop for OpenTUI's input to reach React, which reports nothing when it has
    await act(() => Bun.sleep(0));
    await setup.renderOnce();

    return setup.captureCharFrame();
  };
};

test('scrolls only as far as keeps the focused row in view', async () => {
  const press = await mount();

  expect(await press()).toContain(label(1));
  expect(await press('j')).toContain(label(1));

  const down = await press('j', 29);

  expect(down).toContain(label(31));
  expect(down).not.toContain(label(32));
  expect(down).not.toContain(label(1));
  expect(await press('k')).toContain(label(31));

  const top = await press('g', 2);

  expect(top).toContain(label(1));
  expect(top).not.toContain(label(31));
});
