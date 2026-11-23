import * as z from 'zod/mini';

/**
 * A web server on the owner's computer. `address` is where a phone opens it while it runs, at a port
 * Visor mirrors on its network name or a phone mode client's own; `localUrl` is its address on the
 * computer. `icon` is a path on Visor's origin, and `localIcon` the icon at its own address, for a
 * page on that computer to load.
 */
export const SiteSchema = z.object({
  id: z.string(),
  title: z.string(),
  address: z.optional(z.url({ protocol: /^https?$/ })),
  localUrl: z.string(),
  running: z.boolean(),
  icon: z.optional(z.string()),
  localIcon: z.optional(z.string()),
  /**
   * The conversation whose worktree runs it, as its key and a label to show, and the worktree's
   * service it is, like `web`, which the conversation's header names it by.
   */
  owner: z.optional(
    z.object({
      key: z.string(),
      label: z.string(),
      service: z.optional(z.string()),
      /** Host mode's plain `localhost` address beside the site's proxy name, for what only localhost may load. */
      localhost: z.optional(z.string()),
    }),
  ),
});

export type Site = z.infer<typeof SiteSchema>;

/**
 * The sites, the ids of the servers known as APIs, which no list shows, and each running server's
 * mirror origin by its local ones, like `http://localhost:3000`, so the phone moves a page's calls
 * to another of them, an API say, onto its mirror.
 */
export const SitesSchema = z.object({
  sites: z.array(SiteSchema),
  apis: z.array(z.string()),
  origins: z.record(z.string(), z.url({ protocol: /^https?$/ })),
});
