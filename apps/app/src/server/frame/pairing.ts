import { randomBytes, randomUUID } from 'node:crypto';

import {
  FRAME_LIMITS,
  type FrameDevice,
  type FrameSetup,
  type FrameSetupCreated,
} from '@visor/shared/frame';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '@/server/auth/key-hash';
import {
  createPairingAttempts,
  liveCodes,
  MAX_PAIRING_CODES,
  PairingCodesSchema,
  PairingDigestSchema,
  pairingRow,
  PairingTimestampSchema,
  spendCode,
} from '@/server/auth/pairing-codes';
import type { SecretRow } from '@/server/database/secret-rows';
import { serialize } from '@/server/runtime/serialize';

/** Where the frame reaches Visor while LAN sharing is on: its origin by IP and the pinned certificate. */
export type FrameLan = { url: string; fingerprint: string };

// A device's last visit is written at most this often, so a reconnecting frame doesn't write each time.
const SEEN_EVERY = 60 * 60_000;

/** The kiosk app's adb-only setup entry, which takes the setup code as `--es setup`. */
const FRAME_KIOSK_ACTIVITY = 'com.visor.frame/.Setup';

/** A frame's cookie value: 32 random bytes, base64url. */
export const FRAME_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const StateSchema = z.strictObject({
  version: z.literal(1),
  codes: PairingCodesSchema,
  devices: z
    .array(
      z.strictObject({
        id: z.uuid(),
        name: z.string().min(1).max(FRAME_LIMITS.deviceName),
        model: z.string().min(1).max(FRAME_LIMITS.deviceName).optional(),
        tokenHash: PairingDigestSchema,
        pairedAt: PairingTimestampSchema,
        seenAt: PairingTimestampSchema.optional(),
      }),
    )
    .max(FRAME_LIMITS.devices),
});

type State = z.infer<typeof StateSchema>;

const unavailable = () => new WorkflowControlError('unavailable', 'Frame pairing is unavailable.');

const invalidCode = () =>
  new WorkflowControlError('invalid-request', 'This setup code is invalid, used or expired.');

/** The kiosk's fingerprint form: SHA-256 as lowercase hex without separators. */
const plainFingerprint = (fingerprint: string) => fingerprint.replaceAll(':', '').toLowerCase();

const encodeFrameSetup = (setup: FrameSetup) =>
  Buffer.from(JSON.stringify(setup)).toString('base64url');

type Device = State['devices'][number];

const deviceView = ({
  id,
  name,
  model,
  pairedAt,
  seenAt,
}: Device): Omit<FrameDevice, 'online'> => ({
  id,
  name,
  ...(model ? { model } : {}),
  pairedAt: new Date(pairedAt).toISOString(),
  ...(seenAt === undefined ? {} : { seenAt: new Date(seenAt).toISOString() }),
});

const NAME = 'Wall frame';

// "Wall frame", or "Wall frame 2" and on while that's taken.
const defaultName = (devices: readonly Device[]) => {
  const names = new Set(devices.map((device) => device.name));
  let number = 1;

  while (names.has(number === 1 ? NAME : `${NAME} ${number}`)) number++;

  return number === 1 ? NAME : `${NAME} ${number}`;
};

// The pairings' record. This is the row's only writer, so after the first read the copy in memory
// is the row.
const createStore = (secretRow: SecretRow) => {
  const row = pairingRow(secretRow, unavailable);
  let cached: State | undefined;

  const write = async (state: State) => {
    await row.write(state);
    cached = structuredClone(state);
  };

  const read = async (): Promise<State> => {
    if (cached) return structuredClone(cached);

    const value = await row.read();
    const parsed = value === undefined ? undefined : StateSchema.safeParse(value);

    if (parsed && !parsed.success) throw unavailable();

    cached = parsed?.data ?? { version: 1 as const, codes: [], devices: [] };

    return structuredClone(cached);
  };

  return { read, write };
};

type Store = ReturnType<typeof createStore>;

/** What a frame says about itself when it pairs: the owner's name for it, and its maker and model. */
type PairAs = { name?: string | undefined; device?: string | undefined };

// A new setup code, kept as its hash; the oldest unused code makes way so the owner can always
// make another.
const createSetup = async (
  { read, write }: Store,
  lan: FrameLan,
  ca: string | undefined,
  time: number,
): Promise<FrameSetupCreated> => {
  const state = await read();

  state.codes = liveCodes(state.codes, time);

  if (state.codes.length >= MAX_PAIRING_CODES) state.codes.shift();

  const code = randomBytes(24).toString('base64url');
  const expiresAt = time + FRAME_LIMITS.setupMs;

  const authority = ca === undefined ? undefined : plainFingerprint(ca);

  const setup = encodeFrameSetup({
    v: 2,
    url: lan.url,
    fingerprint: plainFingerprint(lan.fingerprint),
    ...(authority ? { ca: authority } : {}),
    code,
  });

  state.codes.push({ hash: hashKey(code), expiresAt });
  await write(state);

  return {
    setup,
    expiresAt,
    command: `adb shell am start -n ${FRAME_KIOSK_ACTIVITY} --es setup ${setup}`,
    ...(authority ? { ca: authority } : {}),
  };
};

const renameDevice = async ({ read, write }: Store, id: string, name: string) => {
  const state = await read();
  const device = state.devices.find((entry) => entry.id === id);

  if (!device) throw new RequestError('not-found', "That frame isn't paired.");

  device.name = name;
  await write(state);

  return deviceView(device);
};

/**
 * Paired frames, kept in the profile's secrets store as token hashes. A setup code is used once,
 * a frame's capability is its cookie's token, and revoking a frame forgets it at once.
 */
export const createFramePairings = (row: SecretRow, now = Date.now) => {
  const key = `frame-pairings:${randomUUID()}`;
  const revoked = new Set<(id: string) => void>();

  const attempts = createPairingAttempts({
    now,
    invalid: invalidCode,
    limited: () =>
      new RequestError('unavailable', 'Too many setup attempts. Try again in a minute.'),
  });

  const serial = <T>(operation: () => Promise<T>) => serialize(key, operation);

  const store = createStore(row);
  const { read, write } = store;

  const redeem = async (code: string, { name, device: model }: PairAs) => {
    const time = now();

    attempts.check(time);

    const state = await read();
    const codes = spendCode(state.codes, code, time);

    if (!codes) return attempts.refuse();

    if (state.devices.length >= FRAME_LIMITS.devices)
      throw new WorkflowControlError(
        'unavailable',
        `Visor pairs up to ${FRAME_LIMITS.devices} frames. Revoke one in Settings, Frame first.`,
      );

    const token = randomBytes(32).toString('base64url');

    const device: Device = {
      id: randomUUID(),
      name: name?.trim() || defaultName(state.devices),
      ...(model?.trim() ? { model: model.trim() } : {}),
      tokenHash: hashKey(token),
      pairedAt: time,
      seenAt: time,
    };

    state.codes = codes;
    state.devices.push(device);
    await write(state);

    return { id: device.id, name: device.name, token };
  };

  const authorize = async (token: string | undefined) => {
    if (!token || !FRAME_TOKEN.test(token)) return undefined;

    const hash = hashKey(token);

    return (await read()).devices.find((device) => device.tokenHash === hash)?.id;
  };

  const seen = async (id: string) => {
    const state = await read();
    const device = state.devices.find((entry) => entry.id === id);
    const time = now();

    if (!device || (device.seenAt !== undefined && time - device.seenAt < SEEN_EVERY)) return;

    device.seenAt = time;
    await write(state);
  };

  const revoke = async (id: string) => {
    const state = await read();
    const devices = state.devices.filter((device) => device.id !== id);

    if (devices.length === state.devices.length) return;

    await write({ ...state, devices });

    for (const listener of revoked) listener(id);
  };

  return {
    /**
     * A new one-time setup code for a frame to reach Visor at `lan`, trusting the certificate
     * authority whose SHA-256 is `ca` once it has fetched it.
     */
    create: (lan: FrameLan, ca?: string) => serial(() => createSetup(store, lan, ca, now())),
    /** Exchanges a setup code for a device and its token, which only the frame's cookie keeps. */
    redeem: (code: string, as: PairAs = {}) => serial(() => redeem(code, as)),
    list: () => serial(async () => (await read()).devices.map(deviceView)),
    rename: (id: string, name: string) => serial(() => renameDevice(store, id, name)),
    revoke: (id: string) => serial(() => revoke(id)),
    /** The paired device a token belongs to, if any. */
    authorize: (token: string | undefined) => serial(() => authorize(token)),
    active: (id: string) =>
      serial(async () => (await read()).devices.some((device) => device.id === id)),
    seen: (id: string) => serial(() => seen(id)),
    /** Calls `listener` with each revoked device's id, so its streams end at once. */
    onRevoke: (listener: (id: string) => void) => {
      revoked.add(listener);

      return () => revoked.delete(listener);
    },
  };
};
