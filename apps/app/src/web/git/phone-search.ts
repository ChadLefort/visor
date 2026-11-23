import type { GIT_SIDES, GitTarget } from '@visor/shared/git';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

const commitId = z.string().check(z.regex(/^[a-f0-9]{40}$/));

/** Whose checkout a hosted Git page shows: a Code folder's or a conversation's. */
const TARGET = {
  folder: param(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  key: param(z.string().check(z.minLength(1), z.maxLength(200))),
  phone: param(z.literal(true)),
};

export const GitFileSearchSchema = searchSchema({
  ...TARGET,
  path: param(z.string().check(z.minLength(1), z.maxLength(4096))),
  // Spelled out, so the route tree doesn't bring every Git schema into the first load.
  side: param(z.enum(['staged', 'unstaged'] as const satisfies typeof GIT_SIDES)),
});

export const GitCommitSearchSchema = searchSchema({ ...TARGET, id: param(commitId) });

export const searchTarget = ({
  folder,
  key,
}: {
  folder?: string;
  key?: string;
}): GitTarget | undefined => {
  if (key) return { key };

  if (folder) return { folder };
};
