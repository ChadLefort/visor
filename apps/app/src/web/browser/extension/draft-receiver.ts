import {
  EXTENSION_RECEIVER_POLICY,
  ExtensionDeliverySchema,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionAck } from '@visor/shared/browser/browser-extension';
import { MAX_PICKS } from '@visor/shared/browser/browser-pick';

import { addPick, pendingPicks } from '../picks';

export const createExtensionDraftReceiver = (now = Date.now) => {
  const received = new Map<string, { hash: string; expiresAt: number }>();

  return async (
    input: unknown,
    receiverId: string,
    active: () => boolean,
  ): Promise<ExtensionAck['error']> => {
    const parsed = ExtensionDeliverySchema.safeParse(input);

    if (!parsed.success || parsed.data.receiverId !== receiverId) return 'invalid';

    if (!active()) return 'closed';

    const capture = parsed.data;

    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(capture)),
    );

    const hash = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');

    if (!active()) return 'closed';

    for (const [id, receipt] of received) {
      if (receipt.expiresAt <= now()) received.delete(id);
    }

    const previous = received.get(capture.id);

    if (previous) return previous.hash === hash ? undefined : 'invalid';

    if (received.size >= EXTENSION_RECEIVER_POLICY.receipts) return 'busy';

    if (pendingPicks(capture.key).length >= MAX_PICKS) return 'full';

    addPick(capture.key, capture.pick);
    received.set(capture.id, { hash, expiresAt: now() + EXTENSION_RECEIVER_POLICY.receiptMs });

    return undefined;
  };
};
