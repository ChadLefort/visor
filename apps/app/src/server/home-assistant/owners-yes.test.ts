import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { sendEntry } from '@visor/shared/composer/send-notes';
import { voiceMessage } from '@visor/shared/speech/speech';

import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { hearWord } from '~/server/workflow/owners-word';

import { requireOwnersYes } from './owners-yes';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

const MINUTE = 60_000;

const chat = async (origin?: 'voice' | 'agent') => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models: createModels() },
    context,
  );

  cleanups.push(() => harness.close(context));

  const root = await harness.root(context);
  let requests = 0;
  let later = 0;

  await harness.commit(async (tx) => {
    (await tx.doc(ItemDoc, root.id)).item = {
      key: 'chat-1',
      conversationId: root.id,
      ...(origin ? { origin } : {}),
    } as StoredItem;
  }, context);

  const send = async (text: string, spoken: boolean, owner: boolean) => {
    const requestId = `request-${++requests}`;

    if (owner) {
      await harness.commit(
        async (tx) => hearWord(tx, await requireItem(tx, root.id), requestId, 'owner'),
        context,
      );
    }

    await root.submit(
      {
        type: 'write',
        requestId,
        entry: sendEntry(text, spoken ? { spoken: true } : undefined),
      },
      context,
    );
  };

  return {
    say: (text: string) => send(text, true, false),
    type: (text: string) => send(text, false, true),
    report: (text: string) => send(text, false, false),
    wait: (ms: number) => {
      later += ms;
    },
    act: async (service = 'unlock', id = 'lock.front') =>
      requireOwnersYes(
        {
          commit: (change) => harness.commit(change, context),
          now: () => Date.now() + later,
        },
        root.id,
        { domain: 'lock', service, data: {} },
        async () => [{ id, name: id }],
        context,
      ).then(
        () => 'ran',
        () => 'held',
      ),
  };
};

test('a spoken request is held until the next message answers, and one yes is good for one call', async () => {
  const { say, act } = await chat('voice');

  await say('Unlock the front door');
  expect([await act(), await act()]).toEqual(['held', 'held']);

  await say('Yes');
  expect([await act(), await act()]).toEqual(['ran', 'held']);
});

test('a yes covers only the calls the owner was asked about', async () => {
  const { say, act } = await chat('voice');

  await say('Lock up');
  await act('lock', 'lock.front');
  await act('lock', 'lock.back');
  await say('Yes');

  expect([
    await act('unlock', 'lock.front'),
    await act('lock', 'lock.front'),
    await act('lock', 'lock.back'),
  ]).toEqual(['held', 'ran', 'ran']);
});

test('a yes counts only as the very next message, and within minutes', async () => {
  const { say, act, wait } = await chat('voice');

  await say('Unlock the front door');
  await act();
  await say('How warm is it?');
  await say('Yes');
  expect(await act()).toBe('held');

  wait(6 * MINUTE);
  await say('Yes');
  expect(await act()).toBe('held');

  await say('Yes');
  expect(await act()).toBe('ran');
});

test("another agent's report is no answer, a typed one is", async () => {
  const { say, act, report, type } = await chat('voice');

  await say('Unlock the front door');
  await act();
  await report('Yes, unlock it.');
  expect(await act()).toBe('held');

  await type('Yes');
  expect(await act()).toBe('ran');
});

test('a chat that an agent started waits for a yes too', async () => {
  const { report, act, type } = await chat('agent');

  await report('Unlock the front door');
  expect(await act()).toBe('held');

  await type('Yes');
  expect(await act()).toBe('ran');
});

test('elsewhere only what was spoken is held, also in a voice message', async () => {
  const { say, act, type } = await chat();

  await type('Unlock the front door');
  expect(await act()).toBe('ran');

  await say('Unlock the front door');
  expect(await act()).toBe('held');

  await type('Yes');
  expect(await act()).toBe('ran');

  await type(voiceMessage('Unlock the front door', 'a'.repeat(32)));
  expect(await act()).toBe('held');
});
