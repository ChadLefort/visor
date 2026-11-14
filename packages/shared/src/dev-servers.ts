import * as z from 'zod/mini';

/**
 * A web server listening on this machine, like a project's dev server, for the browser pane's
 * start page. `icon` is the page's favicon when it loads, for the start page to show directly.
 */
export const DevServerSchema = z.object({
  port: z.number(),
  url: z.string(),
  title: z.string(),
  command: z.string(),
  icon: z.optional(z.string()),
});

export type DevServer = z.infer<typeof DevServerSchema>;
