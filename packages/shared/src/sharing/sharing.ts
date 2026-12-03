import * as z from 'zod/mini';

import type { InstanceColor, InstanceIcon } from '../link/instances';
import { isWebOrigin } from '../wire';
import { SHORT_NAME } from './network-names';

export const ShortNameSchema = z.string().check(z.regex(SHORT_NAME));

export const isOwnAddress = (address: string) =>
  isWebOrigin(address) && address.startsWith('https://');

export const SHARING_STATES = ['off', 'starting', 'advertising', 'failed', 'closed'] as const;

export type SharingView = {
  available: boolean;
  enabled: boolean;
  state: (typeof SHARING_STATES)[number];
  url?: string;
  name: string;
  hostname: string;
  ownAddress?: string;
  usualHost: string;
  addressFromGroup?: true;
  nameLocked?: string;
  certificate: 'visor' | 'own';
  phones: number;
  publishing: 'bonjour' | 'avahi' | 'none';
  macTrust: 'trusted' | 'untrusted' | 'unavailable';
  problem?: string;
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

export type Nearby = {
  id: string;
  name: string;
  url: string;
  ca: string;
  local?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  linked: boolean;
};

/** Anything on the network can advertise any name or id, so a row is told apart by all it pins. */
export const nearbyKey = ({ id, ca, url, local }: Pick<Nearby, 'id' | 'ca' | 'url' | 'local'>) =>
  `${id} ${ca} ${url} ${local ?? ''}`;
