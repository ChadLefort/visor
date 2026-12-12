import { isAbsolute } from 'node:path';

import { SHARING_STATES } from '@visor/shared/sharing/sharing';
import * as z from 'zod';

import { DEFAULT_HOSTNAME, isLanAddress, LOCAL_HOSTNAME } from './rules';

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
