import { expect, it } from 'bun:test';

import { APNS_ENVELOPE_MAX, ApnsAlertContentSchema, PUSH_ENVELOPE } from '@visor/shared/push';
import vectors from '@visor/shared/push-envelope.fixtures.json';
import * as z from 'zod/mini';

import { createPushKey, sealAlert } from './envelope';
import { envelopeKey, openEnvelope } from './envelope.fixture';

// The iPhone app's `PushEnvelope` tests open the same cases.
const encKey = Buffer.from(vectors.encKey, 'base64url');

it('derives the key and reads the additional data the shared cases were sealed with', () => {
  expect(vectors).toMatchObject({ info: PUSH_ENVELOPE.info, aad: PUSH_ENVELOPE.aad });
  expect(envelopeKey(vectors.pushKey)).toEqual(encKey);

  for (const { enc, plaintext } of vectors.cases) {
    expect(openEnvelope(enc, encKey)).toEqual(plaintext);
    expect(ApnsAlertContentSchema.safeParse(plaintext).success).toBe(true);
  }
});

it('seals each case so the phone opens what was sealed, with a new nonce each time', () => {
  for (const { plaintext } of vectors.cases) {
    const content = z.parse(ApnsAlertContentSchema, plaintext);
    const sealed = sealAlert(content, vectors.pushKey);

    expect(openEnvelope(sealed, encKey)).toEqual(plaintext);
    expect(sealAlert(content, vectors.pushKey).slice(0, 16)).not.toBe(sealed.slice(0, 16));
  }
});

it('opens only under the key it was sealed for, and not once changed', () => {
  const [one] = vectors.cases;

  if (!one) throw new Error('No case');

  const content = z.parse(ApnsAlertContentSchema, one.plaintext);
  const sealed = Buffer.from(sealAlert(content, vectors.pushKey), 'base64url');

  expect(() => openEnvelope(sealed.toString('base64url'), envelopeKey(createPushKey()))).toThrow();

  sealed[20] = (sealed[20] ?? 0) ^ 1;
  expect(() => openEnvelope(sealed.toString('base64url'), encKey)).toThrow();
});

it('gives up the end of a long body so the sealed alert still fits the relay', () => {
  // JSON writes each bell as six bytes.
  const content = { title: '漢'.repeat(200), body: '\u0007'.repeat(500), path: '/chat/c', exp: 1 };
  const sealed = sealAlert(content, vectors.pushKey);
  const opened = z.parse(ApnsAlertContentSchema, openEnvelope(sealed, encKey));

  // It fills what the relay takes, and keeps as much of the body as fits.
  expect(sealed.length).toBeLessThanOrEqual(APNS_ENVELOPE_MAX);
  expect(sealed.length).toBeGreaterThan(APNS_ENVELOPE_MAX - 16);
  expect(opened.body.length).toBeGreaterThan(300);
  expect(opened.body.length).toBeLessThan(500);
  expect(opened.body.endsWith('…')).toBe(true);
  expect({ ...opened, body: content.body }).toEqual(content);
});
