import { expect, it } from 'bun:test';

import { imageUrl } from '@visor/shared/images/attachments';

import { settleChat } from '~/server/runtime/application.fixture';

import { openDemoApp } from './demo-app.fixture';
import { HEAVY_CHAT_ROUNDS, heavyChatReply, seedHeavyChat } from './history';

const openHeavyChat = async (sealed = false) => {
  const { app, repository } = await openDemoApp({ sealed });

  return { app, key: await seedHeavyChat(app, repository) };
};

const count = <T>(items: T[], matches: (item: T) => unknown) => items.filter(matches).length;

it('fills more than a page of entries with pictures, diffs and every kind of tool row', async () => {
  const { app, key } = await openHeavyChat();
  const { messages, earlier } = await app.conversations.snapshot(key);
  const tools = new Set(messages.flatMap(({ toolName }) => toolName ?? []));

  expect(earlier).toBe(true);
  expect(messages.at(-1)?.text).toStartWith(heavyChatReply(HEAVY_CHAT_ROUNDS));
  expect([...tools].toSorted()).toEqual([
    'bash',
    'checklist',
    'codemode',
    'edit',
    'grep',
    'read',
    'screen',
    'web_fetch',
    'web_search',
    'write',
  ]);
  expect(count(messages, ({ role, images }) => role === 'user' && images?.length)).toBeGreaterThan(
    5,
  );
  expect(count(messages, ({ role, images }) => role === 'tool' && images?.length)).toBeGreaterThan(
    5,
  );
  expect(count(messages, ({ toolEdit }) => toolEdit)).toBeGreaterThan(5);
  expect(count(messages, ({ error }) => error)).toBe(0);
});

it.each([
  ['as the simulator bench has it', false],
  ['sealed, as a phone has it', true],
])('runs a live pass without a failed tool, as often as it is asked for, %s', async (_, sealed) => {
  const { app, key } = await openHeavyChat(sealed);
  const before = await app.conversations.snapshot(key);

  for (const pass of [1, 2]) {
    await app.conversations.message(
      key,
      'Run the next pass on the chamber board.',
      'followUp',
      `pass-${pass}`,
    );
    await settleChat(app, key);
  }

  const { messages } = await app.conversations.snapshot(key);

  const added = messages.slice(
    messages.findIndex(({ id }) => id === before.messages.at(-1)?.id) + 1,
  );

  expect(messages.at(-1)?.text).toStartWith('Live pass 2 is done.');
  expect(added.filter(({ error }) => error).map(({ toolName, text }) => [toolName, text])).toEqual(
    [],
  );
  expect(count(added, ({ toolEdit }) => toolEdit)).toBe(4);

  const pictures = await Promise.all(
    added
      .flatMap(({ images = [] }) => images)
      .map(async (image) => {
        const [entry = 0, index = 0] = imageUrl(image).split('/').slice(-2).map(Number);

        return Bun.hash((await (await app.conversations.image(key, entry, index))?.bytes()) ?? '');
      }),
  );

  expect(new Set(pictures).size).toBe(5);
  expect(count(messages, ({ role }) => role === 'system')).toBe(0);
});
