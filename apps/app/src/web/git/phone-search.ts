import type { GIT_SIDES, GitTarget } from '@visor/shared/git/git';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

export const GitPageSearchSchema = searchSchema({
  folder: param(z.string()),
  key: param(z.string()),
  phone: param(z.literal(true)),
  path: param(z.string()),
  // Spelled out, so the route tree doesn't bring every Git schema into the first load.
  side: param(z.enum(['staged', 'unstaged'] as const satisfies typeof GIT_SIDES)),
  id: param(z.string()),
});

export const searchTarget = ({
  folder: directory,
  key,
}: {
  folder?: string;
  key?: string;
}): GitTarget | undefined => {
  if (key) return { key };

  if (directory) return { folder: directory };
};
