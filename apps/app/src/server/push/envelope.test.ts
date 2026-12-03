import { expect, it } from 'bun:test';

import {
  APNS_ENVELOPE_MAX,
  ApnsAlertContentSchema,
  ApnsRelayRequestSchema,
  LIVE_ACTIVITY_LIMITS,
  LiveActivityContentSchema,
  PUSH_ENVELOPE,
  PUSH_RUN_MAC,
} from '@visor/shared/notifications/push';
import vectors from '@visor/shared/notifications/push-envelope.fixtures.json';
import * as z from 'zod/mini';

import { startMessage } from './activities';
import { createPushKey, runMac, sealAlert, signRuns } from './envelope';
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

  expect(sealed.length).toBeLessThanOrEqual(APNS_ENVELOPE_MAX);
  expect(sealed.length).toBeGreaterThan(APNS_ENVELOPE_MAX - 16);
  expect(opened.body.length).toBeGreaterThan(300);
  expect(opened.body.length).toBeLessThan(500);
  expect(opened.body.endsWith('…')).toBe(true);
  expect({ ...opened, body: content.body }).toEqual(content);
});

it('signs each shared run case as the phone checks it, and no run changed after', () => {
  expect(vectors.runMac).toMatchObject({ info: PUSH_RUN_MAC.info, bytes: PUSH_RUN_MAC.bytes });

  for (const { run, mac } of vectors.runMac.cases) {
    const content = z.parse(LiveActivityContentSchema, {
      runs: [run],
      running: 1,
      needs: 0,
      detail: '',
    });

    expect(signRuns(content, vectors.pushKey).runs.map((signed) => signed.mac)).toEqual([mac]);

    for (const parsed of content.runs) {
      expect(runMac({ ...parsed, title: `${run.title}.` }, vectors.pushKey)).not.toBe(mac);
      expect(runMac(parsed, createPushKey())).not.toBe(mac);
    }
  }
});

it('keeps a Live Activity start with three signed runs, every field at its longest, within 4 KB', () => {
  const run = (index: number) => ({
    key: `${index}`.repeat(200),
    title: 'T'.repeat(LIVE_ACTIVITY_LIMITS.title),
    stage: 'S'.repeat(LIVE_ACTIVITY_LIMITS.stage),
    stageId: 's'.repeat(LIVE_ACTIVITY_LIMITS.stage),
    stageIndex: 9,
    stageCount: 10,
    status: 'approval' as const,
    startedAt: 1_795_000_000,
    instance: {
      url: 'u'.repeat(LIVE_ACTIVITY_LIMITS.address),
      name: 'N'.repeat(LIVE_ACTIVITY_LIMITS.instance),
    },
  });

  const content = signRuns(
    { runs: [run(1), run(2), run(3)], running: 0, needs: 3, detail: 'D'.repeat(200) },
    vectors.pushKey,
  );

  const message = startMessage(content, 1_795_000_000_000);

  const request = {
    type: 'liveactivity',
    token: 'ab'.repeat(32),
    device: 'cd'.repeat(32),
    environment: 'production',
    credential: 'c'.repeat(43),
    ...message,
  };

  expect(ApnsRelayRequestSchema.safeParse(request).success).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(message.payload))).toBeLessThan(4096);
});
