import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';

export type FeatureContext = {
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
};
