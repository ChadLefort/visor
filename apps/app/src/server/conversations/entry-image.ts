import type { Context } from '@earendil-works/chord/context';
import type { Conversation, EntryId } from '@earendil-works/pi-durable';

import { durableId } from '~/server/runtime/durable-ids';
import { entryImages } from '~/server/runtime/snapshot/snapshot-messages';

export const readEntryImage = async (
  conversation: Conversation,
  entryId: number,
  index: number,
  context: Context,
) => {
  const target = durableId<EntryId>(entryId);

  const {
    items: [entry],
  } = await conversation.entries({ minEntryId: target, maxEntryId: target }, 1, undefined, context);

  const found = entry?.id === target ? entryImages(entry)[index] : undefined;

  if (!found) return undefined;

  return new Response(Buffer.from(found.data, 'base64'), {
    headers: {
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'Content-Type': found.mimeType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
