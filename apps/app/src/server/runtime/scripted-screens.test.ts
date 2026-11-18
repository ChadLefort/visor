import { expect, it } from 'bun:test';

import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';

import { scriptedScreens } from './extensions';

const tool = (name: string) =>
  defineTool({
    name,
    description: name,
    parameters: obj({}),
    deferred: true,
    execute: async () => ({ output: [] }),
  });

const browser = [
  defineExtension({
    name: 'durable.browser',
    tools: [
      tool('screen_snapshot'),
      tool('screen_click'),
      tool('screen_screenshot'),
      tool('vault_logins'),
    ],
  }),
];

const shape = (extensions: ReturnType<typeof scriptedScreens>) =>
  Object.fromEntries(
    (extensions[0]?.tools ?? []).map((item) => [
      item.name,
      { callers: item.callers ?? ['model'], deferred: item.deferred ?? false },
    ]),
  );

it("calls a page's steps from scripts while code mode is on, and the screenshot stays the model's", () => {
  expect(shape(scriptedScreens(browser, true))).toEqual({
    screen_snapshot: { callers: ['tools'], deferred: false },
    screen_click: { callers: ['tools'], deferred: false },
    screen_screenshot: { callers: ['model'], deferred: true },
    vault_logins: { callers: ['model'], deferred: true },
  });
});

it('leaves every screen tool to the model while code mode is off', () => {
  expect(scriptedScreens(browser, false)).toBe(browser);
});
