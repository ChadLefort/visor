import { afterEach, expect, test } from 'bun:test';

import { testRender } from '@opentui/react/test-utils';
import { act } from 'react';

import { Line } from './Line';

let done: (() => void) | undefined;

afterEach(() => act(() => done?.()));

test('ends text in … only where there is no room for all of it', async () => {
  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <box width={12} flexDirection="column">
        <box flexDirection="row" justifyContent="space-between">
          <Line>
            Fix the <span>login</span>
          </Line>
          <text flexShrink={0}> ▸</text>
        </box>
        <Line>Fix the logi</Line>
        <Line>Fix the login</Line>
      </box>,
      { width: 20, height: 3 },
    );
  });

  done = () => setup.renderer.destroy();
  await act(setup.renderOnce);

  expect(
    setup
      .captureCharFrame()
      .split('\n')
      .map((line) => line.trimEnd())
      .filter(Boolean),
  ).toEqual(['Fix the l… ▸', 'Fix the logi', 'Fix the log…']);
});
