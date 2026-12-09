import { afterEach, expect, test } from 'bun:test';

import { ManualClock } from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { act } from 'react';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
});

const items = ['alpha', 'beta', 'gamma'].map((value) => ({ label: value, value }));

test('dd in normal mode clears the search, so every item shows again', async () => {
  let setup!: Awaited<ReturnType<typeof testRender>>;
  const clock = new ManualClock();

  await act(async () => {
    setup = await testRender(<FuzzySelect items={items} onSelect={() => {}} />, {
      width: 60,
      height: 20,
      clock,
    });
  });
  cleanups.push(() => setup.renderer.destroy());

  const press = async (...keys: string[]) => {
    for (const key of keys) act(() => setup.mockInput.pressKey(key));

    // oxlint-disable-next-line visor/test-sleeps -- a turn of the event loop for OpenTUI's input to reach React, which reports nothing when it has
    await act(() => Bun.sleep(0));
    await setup.renderOnce();

    return setup.captureCharFrame();
  };

  await press('/', 'g', 'a', 'm');
  act(() => setup.mockInput.pressEscape());
  // oxlint-disable-next-line visor/comments -- OpenTUI's Escape timeout
  // OpenTUI holds a lone Escape until its parser's timeout says no sequence follows.
  act(() => clock.advance(1000));

  const searched = await press();

  expect(searched).toContain('gamma');
  expect(searched).not.toContain('alpha');

  const cleared = await press('d', 'd');

  expect(cleared).toContain('alpha');
  expect(cleared).toContain('beta');
});
