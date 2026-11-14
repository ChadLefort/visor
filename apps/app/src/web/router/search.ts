import { parseChatLink } from '@visor/shared/chats';
import { viewById, type ViewId, VIEWS } from '@visor/shared/views';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

// Layout state every workspace view keeps; the path says which view and item are open.
export const DashboardSearchSchema = searchSchema({
  zen: param(z.boolean()),
  terminal: param(z.enum(['open', 'full'])),
  /** The project a new chat starts in. */
  project: param(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  /** The Jira key, pull request URL, task or event a new chat starts linked to. */
  link: param(
    z.string().check(
      z.maxLength(4096),
      z.refine((value) => Boolean(parseChatLink(value))),
    ),
  ),
  /** What a new chat's message box starts with, like a Home Assistant event, for the owner to send. */
  prompt: param(z.string().check(z.maxLength(4000))),
});

export type DashboardSearch = z.infer<typeof DashboardSearchSchema>;

export const viewPath = (view: ViewId) => viewById(view).path;

export const viewFromPath = (pathname: string): ViewId => {
  const segment = `/${pathname.split('/')[1] ?? ''}`;

  return VIEWS.find(({ path }) => path === segment)?.id ?? 'conversation';
};
