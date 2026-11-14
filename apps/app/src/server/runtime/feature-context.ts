import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';

/** Features register before the Harness opens and resolve its conversations when they run. */
export type FeatureContext = {
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
};
