import { expect, test } from 'bun:test';

import type { Extension } from '@earendil-works/pi-durable';

import { createChatScopes } from './scope';

const extension = (name: string, tools: string[]) =>
  ({ name, tools: tools.map((tool) => ({ name: tool })) }) as unknown as Extension;

const EXTENSIONS = [
  extension('durable.workflow', ['stage_report', 'ask_question']),
  extension('durable.browser', [
    'screen_open',
    'vault_logins',
    'screen_fill_login',
    'vault_save_login',
  ]),
  extension('durable.google', ['google_workspace']),
  extension('durable.home-assistant', ['home_assistant']),
  extension('durable.owner-planning', ['todo_list', 'todo_add', 'calendar_add']),
];

// A scope change is a full list or a `remove` list; these tests only make the second kind.
const removed = (change: unknown) =>
  (change as { remove?: readonly { name: string }[] } | null)?.remove?.map((item) => item.name);

test('tickets and project chats lose the bot: its extensions, Google, the vault and planning tools', () => {
  const { work } = createChatScopes(EXTENSIONS);

  expect(removed(work.extensions)).toEqual([
    'durable.google',
    'durable.home-assistant',
    'durable.owner-planning',
  ]);
  expect(removed(work.tools)).toEqual([
    'vault_logins',
    'screen_fill_login',
    'vault_save_login',
    'google_workspace',
    'home_assistant',
    'todo_list',
    'todo_add',
    'calendar_add',
  ]);
});

test('general chats keep the bot and lose only the development tools', () => {
  const { general } = createChatScopes(EXTENSIONS);

  expect(general.extensions).toBeNull();
  expect(removed(general.tools)).toEqual(['stage_report']);
});

test("the day's voice chat is a general one that starts with home and planning tools loaded", () => {
  const { general, voice } = createChatScopes(EXTENSIONS);
  const loaded = voice.modelTools as { add: readonly { name: string }[] };

  expect(voice.extensions).toBeNull();
  expect(voice.tools).toEqual(general.tools);
  expect(loaded.add.map((tool) => tool.name)).toEqual([
    'home_assistant',
    'todo_list',
    'todo_add',
    'calendar_add',
  ]);
});
