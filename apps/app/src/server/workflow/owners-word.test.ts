import { expect, onTestFinished, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';

import { ItemDoc, requireItem } from './documents';
import type { StoredItem } from './documents';
import { firstWords, hearWord, isOwnersTurn, kickoffRequest, readWords } from './owners-word';
import type { SaidBy } from './owners-word';

const context = BACKGROUND_CONTEXT;

const fixture = async (startedBy?: SaidBy) => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models: createModels() },
    context,
  );

  onTestFinished(() => harness.close(context));

  const { id, submit } = await harness.root(context).then((root) => ({
    id: root.id,
    submit: (requestId: string) =>
      root.submit(
        {
          type: 'write',
          requestId,
          entry: {
            kind: 'test.message',
            model: [{ role: 'user', content: requestId, timestamp: 1 }],
          },
        },
        context,
      ),
  }));

  await harness.commit(async (tx) => {
    (await tx.doc(ItemDoc, id)).item = {
      key: 'chat-1',
      conversationId: id,
      ...firstWords('chat-1', startedBy),
    } as StoredItem;
  }, context);

  return {
    hear: (request: string, by?: SaidBy) =>
      harness.commit(async (tx) => hearWord(tx, await requireItem(tx, id), request, by), context),
    arrive: submit,
    kickoff: () => submit(kickoffRequest(id)),
    ownersTurn: () => harness.commit((tx) => isOwnersTurn(tx, id), context),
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

test("it's the owner's turn only while their own message is the latest", async () => {
  const { hear, arrive, ownersTurn } = await fixture();

  await hear('typed', 'owner');
  expect(await ownersTurn()).toBe(false);
  await arrive('typed');
  expect(await ownersTurn()).toBe(true);

  await hear("an agent's report");
  await arrive("an agent's report");
  expect(await ownersTurn()).toBe(false);

  await hear('passed on', { id: 'said elsewhere', at: 1 });
  await arrive('passed on');
  expect(await ownersTurn()).toBe(false);

  await hear('yes', 'owner');
  await arrive('yes');
  expect(await ownersTurn()).toBe(true);
});

test("a chat's first message is the owner's, their cron's, or an agent's", async () => {
  const startedBy = async (by?: SaidBy) => {
    const { kickoff, ownersTurn } = await fixture(by);

    await kickoff();

    return ownersTurn();
  };

  expect(await startedBy('owner')).toBe(true);
  expect(await startedBy('cron')).toBe(true);
  expect(await startedBy({ id: 'said elsewhere', at: 1 })).toBe(false);
  expect(await startedBy()).toBe(false);
});
