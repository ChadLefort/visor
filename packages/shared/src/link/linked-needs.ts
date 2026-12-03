import * as z from 'zod/mini';

import { NeedsYouItemSchema } from '../needs-you/needs-you';
import type { LinkedNow } from './link';

// Catch per field so an unreadable peer payload degrades to omitted needs instead of dropping conversations.
export const SharedNeedsSchema = z.object({
  needs: z.catch(z.optional(z.array(NeedsYouItemSchema)), undefined),
  hiding: z.catch(z.optional(z.array(z.string().check(z.maxLength(1500)))), undefined),
  complete: z.catch(z.optional(z.boolean()), undefined),
});

export type SharedNeeds = z.infer<typeof SharedNeedsSchema>;

export type LinkedNeedsNow = (LinkedNow[number] & SharedNeeds & { commands?: number })[];
