import { ApnsRelayRequestSchema } from '@visor/shared/notifications/push';
import * as z from 'zod/mini';

export const relayedContent = (content: unknown) => {
  const request = z.parse(ApnsRelayRequestSchema, {
    type: 'liveactivity',
    token: 'ab'.repeat(32),
    device: 'cd'.repeat(32),
    environment: 'production',
    credential: 'c'.repeat(43),
    payload: { aps: { event: 'update', timestamp: 0, 'content-state': content } },
  });

  if (request.type !== 'liveactivity') throw new Error('Not a Live Activity.');

  return request.payload.aps['content-state'];
};
