// What linked instances tell each other about Needs you, which only their backends read.
import * as z from 'zod/mini';

import type { LinkedNow } from './link';
import { NeedsYouItemSchema } from './needs-you';

/**
 * A linked instance's own Needs you rows, which it sends beside what it has on now: none it has from
 * other instances. Older instances leave them out, and a list this one can't read shares nothing
 * rather than losing the instance's conversations.
 */
export const SharedNeedsSchema = z.object({
  needs: z.catch(z.optional(z.array(NeedsYouItemSchema)), undefined),
  /** The keys of its dismissals that hide one of its rows now, which `needs` leaves out. */
  hiding: z.catch(z.optional(z.array(z.string().check(z.maxLength(1500)))), undefined),
  /** Whether every source its rows come from has answered, so a row missing from them is gone. */
  complete: z.catch(z.optional(z.boolean()), undefined),
});

export type SharedNeeds = z.infer<typeof SharedNeedsSchema>;

/** Each other linked instance with what it has on now and the Needs you rows it shares. */
export type LinkedNeedsNow = (LinkedNow[number] & SharedNeeds)[];
