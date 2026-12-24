import type { LinkedNow } from '@visor/shared/link/link';
import { NeedsYouItemSchema } from '@visor/shared/needs-you/needs-you';
import * as z from 'zod/mini';

// Catch per field so an unreadable peer payload degrades to omitted needs instead of dropping conversations.
export const SharedNeedsSchema = z.object({
  needs: z.catch(z.optional(z.array(NeedsYouItemSchema)), undefined),
  hiding: z.catch(z.optional(z.array(z.string().check(z.maxLength(1500)))), undefined),
  complete: z.catch(z.optional(z.boolean()), undefined),
});

export type SharedNeeds = z.infer<typeof SharedNeedsSchema>;

export type LinkedNeedsNow = (LinkedNow[number] &
  SharedNeeds & {
    commands?: number;
    /** It answered, but with something this Visor can't read, so `error` doesn't mean it's away. */
    unreadable?: true;
  })[];
