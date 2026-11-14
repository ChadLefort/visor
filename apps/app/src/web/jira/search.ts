import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

const text = (max: number) => z.string().check(z.minLength(1), z.maxLength(max));

/** The Jira page's tab and filters, kept in the address so they survive opening an issue. */
export const JiraSearchSchema = searchSchema({
  tab: param(z.literal('search')),
  q: param(text(200)),
  /** Assignees' account IDs; an empty one is Unassigned. */
  people: listParam(z.string().check(z.regex(/^[\w:-]{0,128}$/))),
  type: listParam(text(100)),
  /** What the Search tab looked for, and the statuses its results narrow to. */
  search: param(text(200)),
  status: listParam(text(100)),
});

export type JiraSearch = z.infer<typeof JiraSearchSchema>;
