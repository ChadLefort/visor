import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';

import { ItemDoc, requireItem } from './documents';
import type { StoredItem } from './documents';
import { hearWord, readWords } from './owners-word';
import type { SaidBy } from './owners-word';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

const fixture = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models: createModels() },
    context,
  );

  cleanups.push(() => harness.close(context));

  const { id, submit } = await harness.root(context).then((root) => ({
    id: root.id,
    submit: (requestId: string) =>
      root.submit({ type: 'write', requestId, entry: { kind: 'test.message' } }, context),
  }));

  await harness.commit(async (tx) => {
    (await tx.doc(ItemDoc, id)).item = { key: 'chat-1', conversationId: id } as StoredItem;
  }, context);

  return {
    hear: (request: string, by?: SaidBy) =>
      harness.commit(async (tx) => hearWord(tx, await requireItem(tx, id), request, by), context),
    arrive: submit,
    use: () =>
      harness.commit(async (tx) => {
        const { asked, owner, spend } = await readWords(tx, await requireItem(tx, id));

        spend();

        return { asked, from: owner?.id };
      }, context),
  };
};

test('a message passed on counts once, and one that arrives after a newer one still counts', async () => {
  const { hear, arrive, use } = await fixture();

  const pass = async (id: string, at: number, request: string) => {
    await hear(request, { id, at });
    await arrive(request);

    return use();
  };

  expect(await pass('second', 2, 'call-1')).toEqual({ asked: true, from: 'second' });
  expect(await pass('first', 1, 'call-2')).toEqual({ asked: true, from: 'first' });
  expect(await pass('first', 1, 'call-3')).toEqual({ asked: false, from: undefined });
  expect(await pass('second', 2, 'call-4')).toEqual({ asked: false, from: undefined });
});

test("the owner's newest message is the one that counts, whatever order they arrived in", async () => {
  const { hear, arrive, use } = await fixture();

  await hear('call-1', { id: 'newer', at: 200 });
  await hear('call-2', { id: 'older', at: 100 });
  await arrive('call-1');
  await arrive('call-2');

  expect(await use()).toEqual({ asked: true, from: 'newer' });
});

test('a message passed on that never went in counts when it is passed on again', async () => {
  const { hear, arrive, use } = await fixture();

  await hear('lost', { id: 'said', at: 1 });
  expect(await use()).toEqual({ asked: false, from: undefined });

  await hear('again', { id: 'said', at: 1 });
  await arrive('again');
  expect(await use()).toEqual({ asked: true, from: 'said' });
});

test('using what was read leaves a message still waiting to be read', async () => {
  const { hear, arrive, use } = await fixture();

  await hear('read', 'owner');
  await arrive('read');
  await hear('waiting', 'owner');
  expect(await use()).toEqual({ asked: true, from: 'read' });

  await arrive('waiting');
  expect(await use()).toEqual({ asked: true, from: 'waiting' });
});

test("any message ends what a cron's prompt allowed, and the prompt is never the owner's own word", async () => {
  const { hear, arrive, use } = await fixture();

  await hear('cron-1', 'cron');
  await arrive('cron-1');
  expect(await use()).toEqual({ asked: true, from: undefined });

  await hear('cron-2', 'cron');
  await arrive('cron-2');
  await hear('someone else');
  expect(await use()).toEqual({ asked: false, from: undefined });
});
