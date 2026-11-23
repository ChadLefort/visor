import { isAbsolute } from 'node:path';

import { SHARING_STATES } from '@visor/shared/sharing';
import * as z from 'zod';

import { createSerial } from '@/server/runtime/serialize';

import { DEFAULT_HOSTNAME, isLanAddress, LOCAL_HOSTNAME } from './rules';
import { LanSharingCleanupError, startLanSharing } from './sharing';

/**
 * Where and how to share. Without certificate files, sharing serves the certificate Visor issues
 * itself for the hostname; files the owner supplies win when they're there.
 */
export type SharingOptions = {
  address: string;
  hostname?: string;
  certificateFile?: string;
  privateKeyFile?: string;
};

export type SharingStatus = {
  state: (typeof SHARING_STATES)[number];
  url?: string;
};

type SharingResource = Awaited<ReturnType<typeof startLanSharing>>;

type SharingFactory = typeof startLanSharing;

const FilePathSchema = z
  .string()
  .max(2048)
  .refine((path) => isAbsolute(path) && !/\p{Cc}/u.test(path));

const SharingOptionsSchema = z.strictObject({
  address: z.string().refine(isLanAddress),
  hostname: z.string().regex(LOCAL_HOSTNAME).optional(),
  certificateFile: FilePathSchema.optional(),
  privateKeyFile: FilePathSchema.optional(),
});

export const parseSharingOptions = (value: unknown): SharingOptions => {
  const parsed = SharingOptionsSchema.safeParse(value);

  if (
    !parsed.success ||
    (parsed.data.certificateFile === undefined) !== (parsed.data.privateKeyFile === undefined)
  ) {
    throw new Error('Invalid LAN sharing options.');
  }

  return { ...parsed.data, hostname: parsed.data.hostname ?? DEFAULT_HOSTNAME };
};

/** The options given on the command line; sharing finds the rest when it starts. */
export const parseSharingOverrides = (value: unknown): Partial<SharingOptions> => {
  const parsed = SharingOptionsSchema.partial().safeParse(value);

  if (!parsed.success) throw new Error('Invalid LAN sharing options.');

  return parsed.data;
};

const SharingStatusSchema = z.strictObject({
  state: z.enum(SHARING_STATES),
  url: z.string().max(128).optional(),
});

export const parseSharingStatus = (value: unknown): SharingStatus => {
  const parsed = SharingStatusSchema.safeParse(value);

  if (!parsed.success) {
    throw new Error('Invalid LAN sharing status.');
  }

  const { state, url: address } = parsed.data;

  if (state === 'off' && address === undefined) return { state };

  if (state === 'off' || address === undefined) {
    throw new Error('Invalid LAN sharing status.');
  }

  const url = new URL(address);

  if (
    url.origin !== address ||
    url.protocol !== 'https:' ||
    !LOCAL_HOSTNAME.test(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error('Invalid LAN sharing URL.');
  }

  return { state, url: address };
};

type RuntimeInput = {
  root: string;
  privateOrigin: string;
  assertOwner: () => Promise<void>;
  metadata: () => Promise<{ passwordConfigured: boolean }>;
  /** The certificate Visor issues itself for a hostname, when no files are given. */
  issue?: (hostname: string) => Promise<{ cert: string; key: string }>;
  start?: SharingFactory;
};

type RuntimeState = {
  resource?: SharingResource;
  options?: SharingOptions;
  stopping: boolean;
  serial: ReturnType<typeof createSerial>;
};

const runtimeStatus = (state: RuntimeState): SharingStatus =>
  state.resource ? { state: state.resource.status(), url: state.resource.url } : { state: 'off' };

const startSharing = async (
  input: RuntimeInput,
  state: RuntimeState,
  validated: SharingOptions & { hostname: string },
) => {
  if (state.stopping) throw new Error('Backend is shutting down.');

  if (state.resource && Bun.deepEquals(state.options, validated)) return runtimeStatus(state);

  if (state.resource)
    throw new Error('Disable the current LAN sharing resource before enabling another.');

  await input.assertOwner();

  const metadata = await input.metadata();

  if (!metadata.passwordConfigured)
    throw new Error('Configure an owner password before enabling network access.');

  const files = validated.certificateFile !== undefined;

  if (!files && !input.issue) throw new Error('Supply TLS certificate and key files.');

  const tls = files ? undefined : await input.issue?.(validated.hostname);

  try {
    state.resource = await (input.start ?? startLanSharing)({
      ...validated,
      ...(tls ? { tls } : {}),
      root: input.root,
      privateOrigin: input.privateOrigin,
      assertOwner: input.assertOwner,
      passwordConfigured: metadata.passwordConfigured,
    });
  } catch (error) {
    if (error instanceof LanSharingCleanupError) state.resource = error.resource;

    throw error;
  }

  state.options = validated;

  return runtimeStatus(state);
};

const stopSharing = async (state: RuntimeState) => {
  if (state.resource) {
    await state.resource.close();
    state.resource = undefined;
    state.options = undefined;
  }

  return runtimeStatus(state);
};

export const createSharingRuntime = (input: RuntimeInput) => {
  const state: RuntimeState = { stopping: false, serial: createSerial() };
  const status = () => runtimeStatus(state);

  // Sharing with the owner's certificate files may leave the name out.
  const share = (options: SharingOptions) => {
    const validated = { ...options, hostname: options.hostname ?? DEFAULT_HOSTNAME };

    if (state.stopping) return Promise.reject(new Error('Backend is shutting down.'));

    return state.serial(() => startSharing(input, state, validated));
  };

  const unshare = () => state.serial(() => stopSharing(state));

  const close = () => {
    state.stopping = true;

    return unshare().then(() => {});
  };

  // Where Home Assistant and a wall frame reach Visor while sharing is advertised: by the LAN
  // address itself, since neither Home Assistant's container nor Android 6 resolves `.local` names.
  const address = () => {
    if (state.resource?.status() !== 'advertising' || !state.options) return undefined;

    const { port } = new URL(state.resource.url);

    return {
      url: `https://${state.options.address}${port ? `:${port}` : ''}`,
      fingerprint: state.resource.fingerprint,
    };
  };

  const siteHost = () =>
    state.resource?.status() === 'advertising' ? state.resource.siteHost() : undefined;

  return { share, unshare, status, address, siteHost, close, options: () => state.options };
};
