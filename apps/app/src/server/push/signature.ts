import { createHmac, randomBytes } from 'node:crypto';

import type { ApnsSignedFields } from '@visor/shared/push';

/** The key one phone's alerts are signed with: 32 random bytes as base64url. */
export const createPushKey = () => randomBytes(32).toString('base64url');

/**
 * The text both ends sign, which the iPhone app builds again from what arrived: JSON with its keys
 * in order and absent fields left out.
 */
export const signedText = (fields: ApnsSignedFields) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(fields)
        .filter(([, value]) => value !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : 1)),
    ),
  );

export const signatureOf = (fields: ApnsSignedFields, pushKey: string) =>
  createHmac('sha256', Buffer.from(pushKey, 'base64url'))
    .update(signedText(fields))
    .digest('base64url');
