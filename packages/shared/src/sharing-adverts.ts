import * as z from 'zod';

import {
  InstanceColorSchema,
  type InstanceIcon,
  InstanceIconSchema,
  InstanceNameSchema,
} from './instances';
import { isOwnAddress } from './sharing';

/** Another Visor sharing on this network, as its advertisement describes it. Nothing here is trusted. */
export type Found = {
  id: string;
  name: string;
  url: string;
  color?: string;
  icon?: InstanceIcon;
  /** Its certificate authority's SHA-256, which linking checks again over the wire. */
  ca?: string;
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
});

/** One advertisement's TXT pairs, checked, with its service name as the fallback name. */
export const foundFrom = (service: string, pairs: string[]): Found | undefined => {
  const txt = Object.fromEntries(
    pairs.flatMap((pair) => {
      const at = pair.indexOf('=');

      return at > 0 ? [[pair.slice(0, at), pair.slice(at + 1)]] : [];
    }),
  );

  const parsed = TxtSchema.safeParse(txt);

  if (!parsed.success) return undefined;

  const { id, url, name, color, icon, ca } = parsed.data;
  const fallback = InstanceNameSchema.safeParse(service.slice(0, 40).trim());

  return {
    id,
    url,
    name: name ?? (fallback.success ? fallback.data : new URL(url).hostname),
    ...(color ? { color } : {}),
    ...(icon ? { icon } : {}),
    ...(ca ? { ca } : {}),
  };
};
