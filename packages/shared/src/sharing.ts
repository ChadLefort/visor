import * as z from 'zod/mini';

import type { InstanceColor, InstanceIcon } from './instances';
import { SHORT_NAME } from './network-names';
import { isWebOrigin } from './wire';

export const ShortNameSchema = z.string().check(z.regex(SHORT_NAME));

/** How the owner's own address, for a reverse proxy, must look: an HTTPS origin and nothing more. */
export const isOwnAddress = (address: string) =>
  isWebOrigin(address) && address.startsWith('https://');

export const SHARING_STATES = ['off', 'starting', 'advertising', 'failed', 'closed'] as const;

/** LAN sharing as Settings shows it. Keys and certificates' private halves never leave the server. */
export type SharingView = {
  /** Whether this backend can share at all; development servers can't. */
  available: boolean;
  /** Whether the owner turned sharing on. */
  enabled: boolean;
  state: (typeof SHARING_STATES)[number];
  /**
   * Where phones and other instances reach this one: the owner's own address when set, else the
   * address the linked group knows it by, else its network name's.
   */
  url?: string;
  /** The short network name, and the `.local` name it makes. */
  name: string;
  hostname: string;
  ownAddress?: string;
  /** Visor's own certificates, or the owner's from the profile's `credentials/tls`. */
  certificate: 'visor' | 'own';
  /** How many phones have been set up with Add a phone. */
  phones: number;
  /** How the name is advertised: Bonjour on macOS, Avahi on Linux, or not at all. */
  publishing: 'bonjour' | 'avahi' | 'none';
  /** Whether this Mac trusts Visor's certificates; other systems can't be asked. */
  macTrust: 'trusted' | 'untrusted' | 'unavailable';
  /** Why sharing isn't on, when it failed to start. */
  problem?: string;
};

/**
 * The certificate authority behind this instance's and its linked group's LAN certificates, for the
 * iPhone app to pin when it signed in through an address the system already trusts: DER as base64,
 * and its SHA-256 as lowercase hex. Null before Visor has one.
 */
export type SharingAuthority = { authority: { der: string; sha256: string } | null };

/** Whether a network name is free on this network, and the next one that is when it isn't. */
export type NameCheck = { available: boolean; suggestion?: string };

export const SharingSwitchSchema = z.strictObject({ enabled: z.boolean() });

export const SharingNameSchema = z.strictObject({ name: ShortNameSchema });

export const SharingAddressSchema = z.strictObject({
  address: z.nullable(z.string().check(z.maxLength(2048), z.refine(isOwnAddress))),
});

/** Another Visor sharing on this network, as Settings, Nearby lists it. */
export type Nearby = {
  id: string;
  name: string;
  url: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  /** Whether it's in this instance's linked group already. */
  linked: boolean;
};
