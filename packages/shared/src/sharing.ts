import * as z from 'zod/mini';

import type { InstanceColor, InstanceIcon } from './instances';
import { SHORT_NAME } from './network-names';
import { isWebOrigin } from './wire';

export const ShortNameSchema = z.string().check(z.regex(SHORT_NAME));

export const isOwnAddress = (address: string) =>
  isWebOrigin(address) && address.startsWith('https://');

export const SHARING_STATES = ['off', 'starting', 'advertising', 'failed', 'closed'] as const;

export type SharingView = {
  /** Whether this backend can share at all; development servers can't. */
  available: boolean;
  enabled: boolean;
  state: (typeof SHARING_STATES)[number];
  url?: string;
  name: string;
  hostname: string;
  ownAddress?: string;
  /** The host others reach this instance at without an own address: the group's, or the network name. */
  usualHost: string;
  /** The own address is the one the linked group reaches this instance at, which stays while it's linked. */
  addressFromGroup?: true;
  nameLocked?: string;
  /** Visor's own certificates, or the owner's from the profile's `credentials/tls`. */
  certificate: 'visor' | 'own';
  phones: number;
  publishing: 'bonjour' | 'avahi' | 'none';
  /** Whether this Mac trusts Visor's certificates; other systems can't be asked. */
  macTrust: 'trusted' | 'untrusted' | 'unavailable';
  problem?: string;
  /** The SHA-256 of the authority behind Visor's own certificate here, to compare on other devices. */
  authority?: string;
  /**
   * The linked group's certificate authority changed since this instance took its certificate
   * from it. Nothing from the new one is served or trusted until the owner confirms it here.
   */
  authorityChange?: AuthorityChange;
};

export type AuthorityChange = { holder: string; fingerprint: string; previous: string };

export const AuthorityConfirmSchema = z.strictObject({
  fingerprint: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
});

/**
 * The certificate authority behind this instance's and its linked group's LAN certificates, for the
 * iPhone app to pin when it signed in through an address the system already trusts: DER as base64,
 * and its SHA-256 as lowercase hex. Null before Visor has one.
 */
export type SharingAuthority = { authority: { der: string; sha256: string } | null };

export type NameCheck = { available: boolean; suggestion?: string };

export const SharingSwitchSchema = z.strictObject({ enabled: z.boolean() });

export const SharingNameSchema = z.strictObject({ name: ShortNameSchema });

export const SharingAddressSchema = z.strictObject({
  address: z.nullable(z.string().check(z.maxLength(2048), z.refine(isOwnAddress))),
});

/**
 * Another Visor sharing on this network, as Settings, Nearby lists it. What it advertises is
 * unverified, so two rows may share an id; its address and authority tell them apart.
 */
export type Nearby = {
  id: string;
  name: string;
  url: string;
  /** Its certificate authority's SHA-256 as lowercase hex, which linking pins. */
  ca: string;
  /** Its `.local` address, when `url` is its owner's own: where linking pins that authority. */
  local?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  linked: boolean;
};

/** Anything on the network can advertise any name or id, so a row is told apart by all it pins. */
export const nearbyKey = ({ id, ca, url, local }: Pick<Nearby, 'id' | 'ca' | 'url' | 'local'>) =>
  `${id} ${ca} ${url} ${local ?? ''}`;
