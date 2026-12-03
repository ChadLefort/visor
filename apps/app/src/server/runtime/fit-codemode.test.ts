import { expect, it } from 'bun:test';

import { defineExtension, defineTool, section } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { fitCodemode } from './extensions';

const tool = (name: string) =>
  defineTool({
    name,
    description: name,
    parameters: obj({}),
    deferred: true,
    execute: async () => ({ output: [] }),
  });

const browser = [
  defineExtension({ name: 'durable.browser', tools: [tool('screen'), tool('vault')] }),
];

const shape = (extensions: ReturnType<typeof fitCodemode>) =>
  Object.fromEntries(
    (extensions[0]?.tools ?? []).map((item) => [
      item.name,
      { callers: item.callers ?? ['model', 'tools'], deferred: item.deferred ?? false },
    ]),
  );

it('offers the screen tool to scripts and the model alike while code mode is on', () => {
  expect(shape(fitCodemode(browser, true))).toEqual({
    screen: { callers: ['model', 'tools'], deferred: false },
    vault: { callers: ['model', 'tools'], deferred: true },
  });
});

it('leaves the screen tool to load on demand while code mode is off', () => {
  expect(shape(fitCodemode(browser, false))).toEqual({
    screen: { callers: ['model', 'tools'], deferred: true },
    vault: { callers: ['model', 'tools'], deferred: true },
  });
});

it('drops the code mode tool and its section together while code mode is off', () => {
  const codemode = defineExtension({
    name: 'codemode',
    tools: [tool('codemode')],
    sections: [section('codemode', () => 'Tools scripts can call.')],
  });

  expect(fitCodemode([codemode], true)[0]?.sections).toHaveLength(1);
  expect(fitCodemode([codemode], false)).toEqual([{ ...codemode, tools: [], sections: [] }]);
});
