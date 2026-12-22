import { describe, expect, test } from 'bun:test';

import { FRAME_LIMITS, FrameSetupSchema } from '@visor/frame-shared/wire/frame';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createFramePairings } from './pairing';

const LAN = {
  url: 'https://192.0.2.7:3141',
  fingerprint: `AB:${'CD:'.repeat(30)}EF`,
};

const fixture = () => {
  let time = Date.parse('2026-11-11T12:00:00Z');
  const rows = createMemorySecretRows();
  const pairings = createFramePairings(rows('frame'), () => time);

  return {
    rows,
    pairings,
    advance: (ms: number) => {
      time += ms;
    },
  };
};

const decode = (setup: string) =>
  FrameSetupSchema.parse(JSON.parse(Buffer.from(setup, 'base64url').toString('utf8')));

describe('frame pairing', () => {
  test('a setup code carries the LAN origin, the plain fingerprint and the adb command', async () => {
    const { pairings } = fixture();
    const created = await pairings.create(LAN);
    const setup = decode(created.setup);

    expect(setup.url).toBe(LAN.url);
    expect(setup.fingerprint).toBe(`ab${'cd'.repeat(30)}ef`);
    expect(created.command).toBe(
      `adb shell am start -n com.visor.frame/.Setup --es setup ${created.setup}`,
    );
  });

  test('a setup code names the certificate authority the frame fetches and trusts', async () => {
    const { pairings } = fixture();
    const created = await pairings.create(LAN, `12${'34'.repeat(30)}56`);

    expect(decode(created.setup).ca).toBe(`12${'34'.repeat(30)}56`);
    expect(created.ca).toBe(`12${'34'.repeat(30)}56`);
    expect(decode((await pairings.create(LAN)).setup).ca).toBeUndefined();
  });

  test('a code pairs one frame once, and keeps only the token hash', async () => {
    const { pairings, rows } = fixture();
    const { code } = decode((await pairings.create(LAN)).setup);
    const paired = await pairings.redeem(code, { name: 'Kitchen' });

    expect(paired.name).toBe('Kitchen');
    expect(paired.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await pairings.authorize(paired.token)).toBe(paired.id);
    expect(JSON.stringify(await rows('frame').read())).not.toContain(paired.token);
    expect(JSON.stringify(await rows('frame').read())).not.toContain(code);
    await expect(pairings.redeem(code)).rejects.toThrow('invalid, used or expired');
  });

  test('refuses an expired or unknown code, and too many guesses', async () => {
    const { pairings, advance } = fixture();
    const { code } = decode((await pairings.create(LAN)).setup);

    advance(FRAME_LIMITS.setupMs);
    await expect(pairings.redeem(code)).rejects.toThrow('invalid, used or expired');

    for (let attempt = 1; attempt < 30; attempt++) {
      await expect(pairings.redeem(`unknown-code-${attempt}-xxxxxx`)).rejects.toThrow('invalid');
    }

    await expect(pairings.redeem('one-guess-too-many-xxxx')).rejects.toThrow('Too many');
    advance(60_000);
    await expect(pairings.redeem('a-new-minute-xxxxxxxxx')).rejects.toThrow('invalid');
  });

  test('names frames in turn and pairs at most the limit', async () => {
    const { pairings } = fixture();

    for (let index = 0; index < FRAME_LIMITS.devices; index++) {
      await pairings.redeem(decode((await pairings.create(LAN)).setup).code);
    }

    expect((await pairings.list()).map((device) => device.name).slice(0, 3)).toEqual([
      'Wall frame',
      'Wall frame 2',
      'Wall frame 3',
    ]);

    const { code } = decode((await pairings.create(LAN)).setup);

    await expect(pairings.redeem(code)).rejects.toThrow('Revoke one');
  });

  test('revoking forgets the frame and tells its streams', async () => {
    const { pairings } = fixture();
    const paired = await pairings.redeem(decode((await pairings.create(LAN)).setup).code);
    const revoked: string[] = [];

    pairings.onRevoke((id) => revoked.push(id));
    await pairings.revoke(paired.id);

    expect(revoked).toEqual([paired.id]);
    expect(await pairings.authorize(paired.token)).toBeUndefined();
    expect(await pairings.active(paired.id)).toBe(false);
    expect(await pairings.list()).toEqual([]);
  });

  test('ignores malformed tokens and records visits at most hourly', async () => {
    const { pairings, advance } = fixture();
    const paired = await pairings.redeem(decode((await pairings.create(LAN)).setup).code);
    const [first] = await pairings.list();

    expect(await pairings.authorize(undefined)).toBeUndefined();
    expect(await pairings.authorize('short')).toBeUndefined();

    // One character off: a token already ending in A ends in B instead.
    const off = paired.token.endsWith('A') ? 'B' : 'A';

    expect(await pairings.authorize(`${paired.token.slice(0, -1)}${off}`)).toBeUndefined();

    advance(30 * 60_000);
    await pairings.seen(paired.id);
    expect((await pairings.list())[0]?.seenAt).toBe(first?.seenAt);

    advance(31 * 60_000);
    await pairings.seen(paired.id);
    expect((await pairings.list())[0]?.seenAt).not.toBe(first?.seenAt);
  });

  test('keeps at most four unused codes, dropping the oldest', async () => {
    const { pairings } = fixture();
    const codes = [];

    for (let index = 0; index < 5; index++) {
      codes.push(decode((await pairings.create(LAN)).setup).code);
    }

    await expect(pairings.redeem(codes[0] ?? '')).rejects.toThrow('invalid');
    expect((await pairings.redeem(codes[4] ?? '')).name).toBe('Wall frame');
  });

  test('keeps the maker and model a frame pairs with apart from its name', async () => {
    const { pairings } = fixture();

    const pair = async (device?: string) =>
      pairings.redeem(decode((await pairings.create(LAN)).setup).code, { device });

    await pair(' YHK AEEZO ');
    await pair();

    expect((await pairings.list()).map(({ name, model }) => ({ name, model }))).toEqual([
      { name: 'Wall frame', model: 'YHK AEEZO' },
      { name: 'Wall frame 2', model: undefined },
    ]);
  });

  test('renames a frame, and refuses one that is not paired', async () => {
    const { pairings } = fixture();
    const paired = await pairings.redeem(decode((await pairings.create(LAN)).setup).code);

    expect((await pairings.rename(paired.id, 'Hall')).name).toBe('Hall');
    expect((await pairings.list())[0]?.name).toBe('Hall');
    await expect(pairings.rename(crypto.randomUUID(), 'Hall')).rejects.toThrow("isn't paired");
  });

  test('refuses to use a damaged record', async () => {
    const rows = createMemorySecretRows({ frame: { version: 2 } });

    await expect(createFramePairings(rows('frame')).list()).rejects.toThrow('unavailable');
  });
});
