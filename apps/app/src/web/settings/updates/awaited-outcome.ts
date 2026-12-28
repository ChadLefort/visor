import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

const LONGEST_RUN_MS = 6 * 60 * 60_000;

// oxlint-disable-next-line visor/comments -- the Windows app closes for its own update, and another window opens after it
/** When this browser started an update whose end it hasn't said yet. */
export const awaitedOutcome = persistedStore({
  key: 'visor:updates:awaited',
  defaults: { since: 0 },
  schema: z.object({ since: z.optional(z.number()) }),
});

export const awaitOutcome = () => awaitedOutcome.setState({ since: Date.now() });

export const outcomeIsDue = (since: number) => Date.now() - since < LONGEST_RUN_MS;
