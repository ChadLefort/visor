import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { APNS_ENVELOPE_MAX, PUSH_ENVELOPE } from '@visor/shared/push';
import type { ApnsAlertContent } from '@visor/shared/push';

import { clip } from '~/server/chats/text';

export const createPushKey = () => randomBytes(32).toString('base64url');

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TEXT_BYTES = Math.floor((APNS_ENVELOPE_MAX * 3) / 4) - NONCE_BYTES - TAG_BYTES;

// A long body in a script that takes several bytes a letter can outgrow the 4 KB APNs takes, so it
// gives up its end until it fits.
const fitted = (content: ApnsAlertContent) => {
  let body = content.body;

  for (;;) {
    const text = JSON.stringify({ ...content, body });
    const over = Buffer.byteLength(text) - MAX_TEXT_BYTES;

    if (over <= 0 || body.length <= 1) return text;

    // No letter takes more than six bytes of JSON, so this cuts no more than it needs to.
    body = clip(body, Math.max(1, body.length - Math.ceil(over / 6)));
  }
};

export const sealAlert = (content: ApnsAlertContent, pushKey: string) => {
  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from(pushKey, 'base64url'), Buffer.alloc(0), PUSH_ENVELOPE.info, 32),
  );

  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(PUSH_ENVELOPE.aad));
  const sealed = Buffer.concat([cipher.update(fitted(content)), cipher.final()]);

  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString('base64url');
};
