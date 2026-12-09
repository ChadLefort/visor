import { expect, it } from 'bun:test';

import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { scriptedScreens } from './scripted-screens';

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

const shape = (extensions: ReturnType<typeof scriptedScreens>) =>
  Object.fromEntries(
    (extensions[0]?.tools ?? []).map((item) => [
      item.name,
      { callers: item.callers ?? ['model', 'tools'], deferred: item.deferred ?? false },
    ]),
  );

it('offers the screen tool to scripts and the model alike while code mode is on', () => {
  expect(shape(scriptedScreens(browser, true))).toEqual({
    screen: { callers: ['model', 'tools'], deferred: false },
    vault: { callers: ['model', 'tools'], deferred: true },
  });
});

it('leaves the screen tool to load on demand while code mode is off', () => {
  expect(scriptedScreens(browser, false)).toBe(browser);
});
