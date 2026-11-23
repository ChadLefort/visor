import type { GIT_SIDES, GitTarget } from '@visor/shared/git';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

/**
 * A hosted Git page's checkout, a Code folder's or a conversation's, and what it shows: a changed
 * file and its side, or a commit.
 */
export const GitPageSearchSchema = searchSchema({
  folder: param(z.string()),
  key: param(z.string()),
  phone: param(z.literal(true)),
  path: param(z.string()),
  // Spelled out, so the route tree doesn't bring every Git schema into the first load.
  side: param(z.enum(['staged', 'unstaged'] as const satisfies typeof GIT_SIDES)),
  // The server checks what these name; a bad one only shows its error.
  id: param(z.string()),
});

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
