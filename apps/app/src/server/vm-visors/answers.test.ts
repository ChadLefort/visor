import { expect, it } from 'bun:test';

import { SSE_EVENTS } from '@visor/shared/streams/transport';

import { ANSWER_BYTES, answerOf } from './answers';
import type { VmChatList } from './chat-list';
import { followVm } from './follow';
import type { Guest } from './guest';

const chunk = new Uint8Array(1024 * 1024).fill(0x20);

const endless = (start: string) => {
  const read = { bytes: 0 };

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode(start)),
    pull: (controller) => {
      read.bytes += chunk.byteLength;

      if (read.bytes > 3 * ANSWER_BYTES) controller.close();
      else controller.enqueue(chunk);
    },
  });

  return { read, body };
};

it.each([200, 500])(
  'stops reading an answer of a VM that goes on and on, with status %s',
  async (status) => {
    const { read, body } = endless('{"error":"');

    await expect(answerOf(new Response(body, { status }))).rejects.toThrow();
    expect(read.bytes).toBeLessThan(2 * ANSWER_BYTES);
  },
);

it('stops following a VM whose event never ends', async () => {
  const { read, body } = endless(`event: ${SSE_EVENTS.dashboard}\ndata: `);
  const guest = { request: async () => new Response(body) } as unknown as Guest;
  const list = { chatsIn: async () => [] } as unknown as VmChatList;
  const heard = { memory: async () => {}, asks: () => {}, modelCalls: () => {} };

  await expect(followVm('/work/shop', guest, list, heard)).rejects.toThrow('sent more than');
  expect(read.bytes).toBeLessThan(2 * ANSWER_BYTES);
});
