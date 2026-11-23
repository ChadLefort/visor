import * as z from 'zod/mini';

import { WebUrlSchema } from './wire';

/**
 * Sent by the iPhone app's site browser on every request through Visor. A browser can't send it on a
 * page load, so a proxied site never runs on Visor's own origin with the owner's session.
 */
export const SITE_REQUEST_HEADER = 'x-visor-site';

/** How a phone opens a site: at an address it reaches itself, or through Visor at `path`. */
const SiteOpenSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), url: WebUrlSchema }),
  z.object({ kind: z.literal('proxied'), path: z.string().check(z.startsWith('/')) }),
]);

/**
 * A web server on the owner's computer. `url` is its address there, and `icon` a path on Visor's
 * origin. `localIcon` is the icon at its own address, for a page on that computer to load.
 */
export const SiteSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  open: SiteOpenSchema,
  running: z.boolean(),
  icon: z.optional(z.string()),
  localIcon: z.optional(z.string()),
  /** The conversation whose worktree runs it, as its key and a label to show. */
  owner: z.optional(z.object({ key: z.string(), label: z.string() })),
});

export type Site = z.infer<typeof SiteSchema>;

export const SitesSchema = z.object({ sites: z.array(SiteSchema) });

export type Sites = z.infer<typeof SitesSchema>;
