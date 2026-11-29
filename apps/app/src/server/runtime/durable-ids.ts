import type { ConversationId, TaskId } from '@earendil-works/pi-durable';

export const durableId = <I extends TaskId | ConversationId>(value: number): I =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pi-durable keeps idFromNumber private, and its ids are numbers with a type-only brand.
  value as I;
