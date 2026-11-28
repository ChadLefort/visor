import { createDecipheriv, hkdfSync } from 'node:crypto';

import { PUSH_ENVELOPE } from '@visor/shared/push';

/** What the phone does with a sealed alert, for tests: the key it derives from its push key. */
export const envelopeKey = (pushKey: string) =>
  Buffer.from(
    hkdfSync('sha256', Buffer.from(pushKey, 'base64url'), Buffer.alloc(0), PUSH_ENVELOPE.info, 32),
  );

/** Opens a sealed alert with the derived key, as the phone's service extension does. */
export const openEnvelope = (enc: string, key: Buffer): unknown => {
  const bytes = Buffer.from(enc, 'base64url');

  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    .setAAD(Buffer.from(PUSH_ENVELOPE.aad))
    .setAuthTag(bytes.subarray(-16));

  return JSON.parse(
    Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString(),
  );
};
