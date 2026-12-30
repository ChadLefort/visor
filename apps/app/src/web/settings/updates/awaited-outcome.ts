import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

const LONGEST_RUN_MS = 6 * 60 * 60_000;

// oxlint-disable-next-line visor/comments -- when this browser started an update whose end it hasn't said yet; saved, as the Windows app closes for its own and opens another window
export const awaitedOutcome = persistedStore({
  key: 'visor:updates:awaited',
  defaults: { since: 0 },
  schema: z.object({ since: z.optional(z.number()) }),
});

export const awaitOutcome = () => awaitedOutcome.setState({ since: Date.now() });

export const outcomeIsDue = (since: number) => Date.now() - since < LONGEST_RUN_MS;
