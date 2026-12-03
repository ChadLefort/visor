import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';

import { decodeExtensionCode, encodeExtensionCode } from '@visor/shared/browser/browser-extension';
import { WorkflowControlError } from '@visor/shared/responses';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { SecretRow } from '~/server/database/secret-rows';

import { createExtensionPairings } from './pairing';

const ORIGIN = 'http://localhost:3141';
const EXTENSION_ID = 'a'.repeat(32);
const EXTENSION = `chrome-extension://${EXTENSION_ID}`;
const OTHER_EXTENSION = `chrome-extension://${'b'.repeat(32)}`;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

const fixture = () => {
  const row = createMemorySecretRows()('browser-extension');
  let time = 1_000_000;
  const now = () => time;
  const pairings = createExtensionPairings(row, ORIGIN, now);

  return {
    row,
    now,
    pairings,
    advance: (ms: number) => {
      time += ms;
    },
  };
};

const redeemNew = async (pairings: ReturnType<typeof createExtensionPairings>) =>
  pairings.redeem((await pairings.create()).code, EXTENSION);

const invalid = { code: 'invalid-request', name: 'WorkflowControlError' };
const unavailable = { code: 'unavailable', name: 'WorkflowControlError' };

const validState = () => ({
  version: 1,
  origin: ORIGIN,
  codes: [{ hash: 'a'.repeat(64), expiresAt: 2_000_000 }],
  pairings: [
    {
      id: '12345678-1234-4123-8123-123456789012',
      extensionId: EXTENSION_ID,
      tokenHash: 'b'.repeat(64),
      createdAt: 100,
      revokedAt: null,
    },
  ],
});

describe('extension pairings', () => {
  test('issues high entropy codes and tokens, lists metadata, and persists only hashes', async () => {
    const { pairings, row, now } = fixture();
    const created = await pairings.create();
    const decoded = decodeExtensionCode(created.code);

    expect(decoded).toEqual({
      origin: ORIGIN,
      claim: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(created.expiresAt).toBe(now() + 300_000);

    if (!decoded) throw new Error('Expected a pairing code');

    expect(JSON.stringify(await row.read())).not.toContain(decoded.claim);
    expect(await row.read()).toMatchObject({
      codes: [{ hash: hash(decoded.claim), expiresAt: created.expiresAt }],
    });

    const paired = await pairings.redeem(created.code, EXTENSION);

    expect(paired).toEqual({
      id: expect.any(String),
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      origin: ORIGIN,
    });
    expect(await pairings.authorize(paired.token, EXTENSION)).toBe(paired.id);
    expect(await pairings.active(paired.id, EXTENSION)).toBe(true);
    expect(await pairings.list()).toEqual({
      pairings: [{ id: paired.id, extensionId: EXTENSION_ID, createdAt: now(), revokedAt: null }],
    });
    expect(await row.read()).toMatchObject({
      codes: [],
      pairings: [{ tokenHash: hash(paired.token) }],
    });
    expect(JSON.stringify(await row.read())).not.toContain(paired.token);
    expect(JSON.stringify(await row.read())).not.toContain(decoded.claim);
    expect(JSON.stringify(await pairings.list())).not.toContain(hash(paired.token));
  });

  test('expires codes at five minutes and rejects replay', async () => {
    const { pairings, advance } = fixture();
    const first = await pairings.create();

    advance(299_999);
    await pairings.redeem(first.code, EXTENSION);
    await expect(pairings.redeem(first.code, EXTENSION)).rejects.toMatchObject(invalid);

    const second = await pairings.create();

    advance(300_000);
    await expect(pairings.redeem(second.code, EXTENSION)).rejects.toMatchObject(invalid);
  });

  test('rechecks expiration after awaiting storage', async () => {
    const { pairings, row, now, advance } = fixture();
    const { code } = await pairings.create();

    const delayed: SecretRow = {
      read: async () => {
        const value = await row.read();

        advance(300_000);

        return value;
      },
      write: row.write,
    };

    await expect(
      createExtensionPairings(delayed, ORIGIN, now).redeem(code, EXTENSION),
    ).rejects.toMatchObject(invalid);
    expect((await pairings.list()).pairings).toHaveLength(0);
  });

  test('allows exactly one concurrent redemption', async () => {
    const { pairings } = fixture();
    const { code } = await pairings.create();

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => pairings.redeem(code, EXTENSION)),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(9);
    expect((await pairings.list()).pairings).toHaveLength(1);
  });

  test('binds codes to the backend origin and rejects malformed codes', async () => {
    const { pairings } = fixture();
    const { code } = await pairings.create();
    const decoded = decodeExtensionCode(code);

    if (!decoded) throw new Error('Expected a pairing code');

    await expect(
      pairings.redeem(
        encodeExtensionCode({ ...decoded, origin: 'https://other.example' }),
        EXTENSION,
      ),
    ).rejects.toMatchObject(invalid);
    await expect(pairings.redeem('not a code', EXTENSION)).rejects.toMatchObject(invalid);
    await expect(pairings.redeem('x'.repeat(8193), EXTENSION)).rejects.toMatchObject(invalid);
    await pairings.redeem(code, EXTENSION);
  });

  test('rejects noncanonical extension origins without consuming a valid code', async () => {
    const { pairings } = fixture();
    const { code } = await pairings.create();

    for (const origin of [
      ORIGIN,
      `${EXTENSION}/`,
      `${EXTENSION}?x=1`,
      `${EXTENSION}\n`,
      `chrome-extension://${'A'.repeat(32)}`,
      `chrome-extension://${'q'.repeat(32)}`,
      'chrome-extension://short',
    ]) {
      await expect(pairings.redeem(code, origin)).rejects.toMatchObject(invalid);
    }

    const paired = await pairings.redeem(code, EXTENSION);

    expect(await pairings.authorize(paired.token, OTHER_EXTENSION)).toBeUndefined();
    expect(await pairings.active(paired.id, OTHER_EXTENSION)).toBe(false);
    expect(await pairings.authorize(paired.token, `${EXTENSION}/`)).toBeUndefined();
    expect(await pairings.active(paired.id, ORIGIN)).toBe(false);
    expect(await pairings.authorize('wrong', EXTENSION)).toBeUndefined();
    expect(await pairings.authorize('a'.repeat(43), EXTENSION)).toBeUndefined();
    expect(await pairings.active('unknown', EXTENSION)).toBe(false);
  });

  test('restores codes and pairings on restart and rechecks durable revocation', async () => {
    const { pairings, row, now, advance } = fixture();
    const { code } = await pairings.create();
    const restarted = createExtensionPairings(row, ORIGIN, now);
    const paired = await restarted.redeem(code, EXTENSION);

    expect(await pairings.authorize(paired.token, EXTENSION)).toBe(paired.id);
    advance(10);
    await restarted.revoke(paired.id);
    expect(await pairings.active(paired.id, EXTENSION)).toBe(false);
    expect(await pairings.authorize(paired.token, EXTENSION)).toBeUndefined();
    expect(await createExtensionPairings(row, ORIGIN, now).active(paired.id, EXTENSION)).toBe(
      false,
    );
    advance(10);
    await pairings.revoke(paired.id);
    await pairings.revoke('missing');
    expect((await pairings.list()).pairings[0]?.revokedAt).toBe(now() - 10);
    await expect(
      createExtensionPairings(row, 'https://other.example', now).authorize(paired.token, EXTENSION),
    ).rejects.toMatchObject(unavailable);
  });

  test('serializes revocation before subsequent authorization and active checks', async () => {
    const { pairings } = fixture();
    const paired = await redeemNew(pairings);
    const revoked = pairings.revoke(paired.id);
    const authorized = pairings.authorize(paired.token, EXTENSION);
    const active = pairings.active(paired.id, EXTENSION);

    await revoked;
    expect(await authorized).toBeUndefined();
    expect(await active).toBe(false);
  });

  test('bounds pending codes even with concurrent creation and frees expired slots', async () => {
    const { pairings, row, advance } = fixture();
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => pairings.create()));

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(4);
    await expect(pairings.create()).rejects.toMatchObject(unavailable);
    advance(300_000);
    await pairings.create();
    expect(await row.read()).toMatchObject({
      codes: [expect.objectContaining({ expiresAt: 1_600_000 })],
    });
  });

  test('bounds active pairings and evicts only revoked records when full', async () => {
    const { pairings } = fixture();
    const first = await redeemNew(pairings);

    for (let index = 1; index < 20; index += 1) await redeemNew(pairings);

    const { code } = await pairings.create();

    await expect(pairings.redeem(code, EXTENSION)).rejects.toMatchObject(unavailable);
    expect((await pairings.list()).pairings).toHaveLength(20);
    await pairings.revoke(first.id);
    let current = await pairings.redeem(code, EXTENSION);

    for (let index = 0; index < 25; index += 1) {
      await pairings.revoke(current.id);
      current = await redeemNew(pairings);
    }

    expect((await pairings.list()).pairings).toHaveLength(20);
    expect(await pairings.active(first.id, EXTENSION)).toBe(false);
    expect(await pairings.authorize(first.token, EXTENSION)).toBeUndefined();
    expect(await pairings.active(current.id, EXTENSION)).toBe(true);
  });

  test('limits invalid attempts globally to thirty per fixed minute', async () => {
    const { pairings, advance } = fixture();
    const { code } = await pairings.create();

    for (let index = 0; index < 30; index += 1) {
      await expect(
        pairings.redeem('invalid', index % 2 ? EXTENSION : OTHER_EXTENSION),
      ).rejects.toMatchObject(invalid);
    }

    await expect(pairings.redeem(code, EXTENSION)).rejects.toMatchObject(unavailable);
    advance(59_999);
    await expect(pairings.redeem('invalid', OTHER_EXTENSION)).rejects.toMatchObject(unavailable);
    advance(1);
    await pairings.redeem(code, EXTENSION);
    await expect(pairings.redeem('invalid', EXTENSION)).rejects.toMatchObject(invalid);
  });

  test('does not charge successful redemptions against the invalid-attempt budget', async () => {
    const { pairings } = fixture();

    for (let index = 0; index < 31; index += 1) {
      const paired = await redeemNew(pairings);

      await pairings.revoke(paired.id);
    }
  });

  test.each([
    null,
    {},
    { ...validState(), version: 2 },
    { ...validState(), extra: 'secret' },
    { ...validState(), codes: Array.from({ length: 5 }, () => validState().codes[0]) },
    { ...validState(), pairings: Array.from({ length: 21 }, () => validState().pairings[0]) },
    { ...validState(), codes: [{ hash: 'plaintext', expiresAt: 100 }] },
    { ...validState(), codes: [{ ...validState().codes[0], secret: 'raw' }] },
    { ...validState(), codes: [{ ...validState().codes[0], expiresAt: -1 }] },
    { ...validState(), pairings: [{ ...validState().pairings[0], token: 'raw' }] },
    { ...validState(), pairings: [{ ...validState().pairings[0], extensionId: 'invalid' }] },
    { ...validState(), pairings: [{ ...validState().pairings[0], revokedAt: 99 }] },
    { ...validState(), pairings: [...validState().pairings, ...validState().pairings] },
    { ...validState(), codes: [...validState().codes, ...validState().codes] },
  ])('fails closed without replacing malformed stored data %#', async (value) => {
    const row = createMemorySecretRows({ 'browser-extension': value })('browser-extension');
    const pairings = createExtensionPairings(row, ORIGIN);

    await expect(pairings.create()).rejects.toMatchObject(unavailable);
    await expect(pairings.list()).rejects.toMatchObject(unavailable);
    await expect(pairings.revoke('unknown')).rejects.toMatchObject(unavailable);
    await expect(pairings.authorize('a'.repeat(43), EXTENSION)).rejects.toMatchObject(unavailable);
    await expect(pairings.active('unknown', EXTENSION)).rejects.toMatchObject(unavailable);
    expect(await row.read()).toEqual(value);
  });

  test('does not trust cached authorization when storage becomes malformed', async () => {
    const { pairings, row } = fixture();
    const paired = await redeemNew(pairings);

    expect(await pairings.authorize(paired.token, EXTENSION)).toBe(paired.id);
    await row.write({ invalid: true });
    await expect(pairings.active(paired.id, EXTENSION)).rejects.toMatchObject(unavailable);
    await expect(pairings.authorize(paired.token, EXTENSION)).rejects.toMatchObject(unavailable);
  });

  test('fails closed on read failure and recovers its queue after write failure', async () => {
    const { row, now } = fixture();
    let failRead = true;
    let failWrite = false;

    const unreliable: SecretRow = {
      read: async () => {
        if (failRead) throw new Error('read failed');

        return row.read();
      },
      write: async (value) => {
        if (failWrite) throw new Error('write failed');

        await row.write(value);
      },
    };

    const pairings = createExtensionPairings(unreliable, ORIGIN, now);

    await expect(pairings.create()).rejects.toMatchObject(unavailable);
    failRead = false;

    const { code } = await pairings.create();

    failWrite = true;
    await expect(pairings.redeem(code, EXTENSION)).rejects.toMatchObject(unavailable);
    expect((await pairings.list()).pairings).toHaveLength(0);
    failWrite = false;
    await pairings.redeem(code, EXTENSION);
  });

  test.each([
    'not a URL',
    'http://remote.example',
    'http://192.0.2.10:4310',
    'https://example.com/path',
    'https://user:password@example.com',
  ])('defers rejection of unsupported pairing origin %s until use', async (origin) => {
    const row = createMemorySecretRows()('browser-extension');
    const pairings = createExtensionPairings(row, origin);

    await expect(pairings.create()).rejects.toThrow(WorkflowControlError);
    await expect(pairings.create()).rejects.toThrow('HTTPS Visor origin or HTTP on loopback');
    await expect(pairings.redeem('invalid', EXTENSION)).rejects.toThrow('PUBLIC_ORIGIN');
    expect(await pairings.authorize('a'.repeat(43), EXTENSION)).toBeUndefined();
    expect(await pairings.active(crypto.randomUUID(), EXTENSION)).toBe(false);
    expect(await row.read()).toBeUndefined();
  });
});
