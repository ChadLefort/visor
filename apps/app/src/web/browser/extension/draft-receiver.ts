import {
  EXTENSION_RECEIVER_POLICY,
  ExtensionDeliverySchema,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionAck } from '@visor/shared/browser/browser-extension';

import { addPick } from '../picks';

export const createExtensionDraftReceiver = (now = Date.now) => {
  const received = new Map<string, number>();

  return (input: unknown, active: () => boolean): ExtensionAck['error'] => {
    const parsed = ExtensionDeliverySchema.safeParse(input);

    if (!parsed.success) return 'invalid';

    if (!active()) return 'closed';

    const capture = parsed.data;

    for (const [id, expiresAt] of received) {
      if (expiresAt <= now()) received.delete(id);
    }

    if (received.has(capture.id)) return undefined;

    if (!addPick(capture.key, capture.pick)) return 'full';

    received.set(capture.id, now() + EXTENSION_RECEIVER_POLICY.receiptMs);

    return undefined;
  };
};
