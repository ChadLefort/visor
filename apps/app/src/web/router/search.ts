import { parseChatLink } from '@visor/shared/chats/chats';
import { viewById, VIEWS } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

// Layout state every workspace view keeps; the path says which view and item are open.
export const DashboardSearchSchema = searchSchema({
  zen: param(z.boolean()),
  terminal: param(z.enum(['open', 'full'])),
  project: param(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  link: param(
    z.string().check(
      z.maxLength(4096),
      z.refine((value) => Boolean(parseChatLink(value))),
    ),
  ),
  prompt: param(z.string().check(z.maxLength(4000))),
});

export type DashboardSearch = z.infer<typeof DashboardSearchSchema>;

export const viewPath = (view: ViewId) => viewById(view).path;

export const viewFromPath = (pathname: string): ViewId => {
  const segment = `/${pathname.split('/')[1] ?? ''}`;

  return VIEWS.find(({ path }) => path === segment)?.id ?? 'conversation';
};
