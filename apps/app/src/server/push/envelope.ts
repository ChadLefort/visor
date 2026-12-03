import { createCipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

import { APNS_ENVELOPE_MAX, PUSH_ENVELOPE, PUSH_RUN_MAC } from '@visor/shared/notifications/push';
import type {
  ApnsAlertContent,
  ApnsBackgroundContent,
  LiveActivityContent,
} from '@visor/shared/notifications/push';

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

const derived = (pushKey: string, info: string) =>
  Buffer.from(hkdfSync('sha256', Buffer.from(pushKey, 'base64url'), Buffer.alloc(0), info, 32));

export const collapseIdFor = (tag: string, pushKey: string) =>
  createHmac('sha256', derived(pushKey, 'visor-push-collapse-1')).update(tag).digest('base64url');

type Run = LiveActivityContent['runs'][number];

const lengthPrefixed = (fields: string[]) =>
  Buffer.concat(
    fields.flatMap((field) => {
      const bytes = Buffer.from(field);
      const length = Buffer.alloc(4);

      length.writeUInt32BE(bytes.length);

      return [length, bytes];
    }),
  );

export const runMac = (run: Omit<Run, 'mac'>, pushKey: string) =>
  createHmac('sha256', derived(pushKey, PUSH_RUN_MAC.info))
    .update(
      lengthPrefixed([
        run.key,
        run.stageId ?? '',
        run.stage,
        run.title,
        run.instance?.url ?? '',
        run.instance?.name ?? '',
      ]),
    )
    .digest()
    .subarray(0, PUSH_RUN_MAC.bytes)
    .toString('base64url');

export const signRuns = (content: LiveActivityContent, pushKey: string): LiveActivityContent => ({
  ...content,
  runs: content.runs.map((run) => ({ ...run, mac: runMac(run, pushKey) })),
});

const seal = (text: string, pushKey: string) => {
  const key = derived(pushKey, PUSH_ENVELOPE.info);

  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(PUSH_ENVELOPE.aad));
  const sealed = Buffer.concat([cipher.update(text), cipher.final()]);

  return Buffer.concat([nonce, sealed, cipher.getAuthTag()]).toString('base64url');
};

export const sealAlert = (content: ApnsAlertContent, pushKey: string) =>
  seal(fitted(content), pushKey);

// oxlint-disable-next-line visor/comments
// What a phone should take off its screen, sealed like an alert, since the ids name chats and tickets.
export const sealBackground = (content: ApnsBackgroundContent, pushKey: string) =>
  seal(JSON.stringify(content), pushKey);

export const clearedBatches = (ids: string[]) => {
  const batches: string[][] = [];
  let batch: string[] = [];

  for (const id of ids) {
    if (Buffer.byteLength(JSON.stringify([...batch, id])) > MAX_TEXT_BYTES - 64 && batch.length) {
      batches.push(batch);
      batch = [];
    }

    batch.push(id);
  }

  return batch.length ? [...batches, batch] : batches;
};
