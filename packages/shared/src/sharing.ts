import * as z from 'zod/mini';

import { InstanceColorSchema, InstanceIconSchema } from './instances';
import { isWebOrigin } from './wire';

/**
 * The part of this instance's network name the owner picks, between `visor-` and `.local`: lower
 * case letters, numbers and dashes, so the whole name stays one mDNS label.
 */
export const SHORT_NAME = /^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/;

/** The `.local` name a short name advertises, like `visor-m3.local`. */
export const networkHostname = (short: string) => `visor-${short}.local`;

/** A short name made from an instance's name, like `m3` from Mac M3, or empty when none fits. */
export const shortNameFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/^mac\s+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 57)
    .replace(/-+$/, '');

export const ShortNameSchema = z.string().check(z.regex(SHORT_NAME));

/** How the owner's own address, for a reverse proxy, must look: an HTTPS origin and nothing more. */
export const isOwnAddress = (address: string) =>
  isWebOrigin(address) && address.startsWith('https://');

export const SHARING_STATES = ['off', 'starting', 'advertising', 'failed', 'closed'] as const;

/** LAN sharing as Settings shows it. Keys and certificates' private halves never leave the server. */
export const SharingViewSchema = z.object({
  /** Whether this backend can share at all; development servers and the demo can't. */
  available: z.boolean(),
  /** Whether the owner turned sharing on. */
  enabled: z.boolean(),
  state: z.enum(SHARING_STATES),
  /** Where phones and other instances reach this one: the owner's own address when set. */
  url: z.optional(z.string()),
  /** The short network name, and the `.local` name it makes. */
  name: z.string(),
  hostname: z.string(),
  ownAddress: z.optional(z.string()),
  /** Visor's own certificates, or the owner's from the profile's `credentials/tls`. */
  certificate: z.enum(['visor', 'own']),
  /** How many phones have been set up with Add a phone. */
  phones: z.number(),
  /** How the name is advertised: Bonjour on macOS, Avahi on Linux, or not at all. */
  publishing: z.enum(['bonjour', 'avahi', 'none']),
  /** Whether this Mac trusts Visor's certificates; other systems can't be asked. */
  macTrust: z.enum(['trusted', 'untrusted', 'unavailable']),
  /** Why sharing isn't on, when it failed to start. */
  problem: z.optional(z.string()),
});

export type SharingView = z.infer<typeof SharingViewSchema>;

/** Whether a network name is free on this network, and the next one that is when it isn't. */
export const NameCheckSchema = z.object({
  available: z.boolean(),
  suggestion: z.optional(z.string()),
});

export type NameCheck = z.infer<typeof NameCheckSchema>;

export const SharingSwitchSchema = z.strictObject({ enabled: z.boolean() });

export const SharingNameSchema = z.strictObject({ name: ShortNameSchema });

export const SharingAddressSchema = z.strictObject({
  address: z.nullable(z.string().check(z.maxLength(2048), z.refine(isOwnAddress))),
});

/** Another Visor sharing on this network, as Settings, Nearby lists it. */
export const NearbySchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
  /** Whether it's in this instance's linked group already. */
  linked: z.boolean(),
});

export type Nearby = z.infer<typeof NearbySchema>;

export const NearbyListSchema = z.array(NearbySchema);

/** A one-time address for a phone to set itself up with, and its QR code as SVG. */
export const PhoneSetupSchema = z.object({
  url: z.string(),
  until: z.number(),
  svg: z.string(),
});

export type PhoneSetup = z.infer<typeof PhoneSetupSchema>;
