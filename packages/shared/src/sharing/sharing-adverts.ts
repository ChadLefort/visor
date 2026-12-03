import * as z from 'zod';

import { InstanceColorSchema, InstanceIconSchema, InstanceNameSchema } from '../link/instances';
import type { InstanceIcon } from '../link/instances';
import { isLocalHostname } from './network-names';
import { isOwnAddress } from './sharing';

export type Found = {
  id: string;
  name: string;
  url: string;
  color?: string;
  icon?: InstanceIcon;
  /** Its certificate authority's SHA-256, which linking checks again over the wire. */
  ca?: string;
  /**
   * Its `.local` address, when `url` is its owner's own, like a reverse proxy's. Linking with a
   * code reaches it here, where its certificate is from the authority it advertises.
   */
  local?: string;
};

const TxtSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  v: z.string(),
  url: z.string().max(2048).refine(isOwnAddress),
  name: z.optional(InstanceNameSchema).catch(undefined),
  color: z.optional(InstanceColorSchema).catch(undefined),
  icon: z.optional(InstanceIconSchema).catch(undefined),
  ca: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional()
    .catch(undefined),
  local: z
    .string()
    .max(2048)
    .refine((url) => isOwnAddress(url) && isLocalHostname(new URL(url).hostname))
    .optional()
    .catch(undefined),
});

export const foundFrom = (service: string, pairs: string[]): Found | undefined => {
  const txt = Object.fromEntries(
    pairs.flatMap((pair) => {
      const at = pair.indexOf('=');

      return at > 0 ? [[pair.slice(0, at), pair.slice(at + 1)]] : [];
    }),
  );

  const parsed = TxtSchema.safeParse(txt);

  if (!parsed.success) return undefined;

  const { id, url, name, color, icon, ca, local } = parsed.data;
  const fallback = InstanceNameSchema.safeParse(service.slice(0, 40).trim());

  return {
    id,
    url,
    name: name ?? (fallback.success ? fallback.data : new URL(url).hostname),
    ...(color ? { color } : {}),
    ...(icon ? { icon } : {}),
    ...(ca ? { ca } : {}),
    ...(local && local !== url ? { local } : {}),
  };
};
