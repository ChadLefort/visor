import { afterEach, expect, spyOn, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { EntryRecord } from '@earendil-works/pi-durable';

import { snapshotMessages } from './snapshot-messages';

const uint32 = (value: number) => [
  (value >>> 24) & 0xff,
  (value >> 16) & 0xff,
  (value >> 8) & 0xff,
  value & 0xff,
];

const chunk = (type: string, body: Uint8Array) =>
  new Uint8Array([...uint32(body.length), ...Buffer.from(type, 'ascii'), ...body, 0, 0, 0, 0]);

const LARGE_PNG = Buffer.concat([
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', new Uint8Array([...uint32(640), ...uint32(480), 8, 2, 0, 0, 0])),
  chunk('IDAT', new Uint8Array(200_000)),
  chunk('IEND', new Uint8Array()),
]).toString('base64');

const decodeSpy = spyOn(Buffer, 'from');

afterEach(() => decodeSpy.mockClear());

const decodedBase64Length = () =>
  decodeSpy.mock.calls.reduce(
    (total, call) =>
      call.at(1) === 'base64' && typeof call[0] === 'string' ? total + call[0].length : total,
    0,
  );

const appendPicture = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    return await conversation.commit(
      (tx) =>
        tx.appendEntry(conversation.id, {
          kind: 'fixture.message',
          model: [
            {
              role: 'user',
              content: [{ type: 'image', mimeType: 'image/png', data: LARGE_PNG }],
              timestamp: 1,
            },
          ],
        }),
      BACKGROUND_CONTEXT,
    );
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
};

test('sizes a stored picture from its header once, though each read parses a fresh entry', async () => {
  const entry: EntryRecord = await appendPicture();

  decodeSpy.mockClear();

  const reads = [structuredClone(entry), structuredClone(entry)].map((fresh) =>
    snapshotMessages([fresh], {}, { imageRefsKey: 'PROJ-1' }),
  );

  for (const messages of reads) {
    expect(messages.at(-1)?.images).toEqual([
      {
        mimeType: 'image/png',
        url: `/api/tickets/PROJ-1/images/${entry.id}/0`,
        width: 640,
        height: 480,
      },
    ]);
  }

  expect(decodedBase64Length()).toBeGreaterThan(0);
  expect(decodedBase64Length()).toBeLessThan(LARGE_PNG.length / 10);
});
