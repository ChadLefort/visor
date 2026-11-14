import { defineDoc } from '@earendil-works/pi-durable';
import { type Pin, type PinInput, PinInputSchema, samePin } from '@visor/shared/pins';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** In the order they were pinned. */
export const PinsDoc = defineDoc<{ pins: Pin[] }>({
  kind: 'durable.pins',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ pins: [] }),
});

/** The chats, tickets and projects there are to pin. */
export type Pinnable = { keys: ReadonlySet<string>; projects: readonly string[] };

type PinOptions = FeatureContext & {
  pinnable: () => Promise<Pinnable>;
};

const present = (pin: Pin, { keys, projects }: Pinnable) =>
  pin.kind === 'item' ? keys.has(pin.key) : projects.includes(pin.path);

/** A removed chat, ticket or project leaves its pin behind, unseen. */
export const livePins = (pins: Pin[], pinnable: Pinnable) =>
  pins.filter((pin) => present(pin, pinnable));

export const readPins = async ({ harness, root, context }: Omit<PinOptions, 'pinnable'>) =>
  // A plain copy, so it still reads once the snapshot settles.
  ((await harness().snapshot(PinsDoc, root().id, context))?.pins ?? []).map((pin) => ({ ...pin }));

/** Pinned chats and tickets, which stay however long they sit. */
export const readPinnedKeys = async (feature: FeatureContext) =>
  new Set((await readPins(feature)).flatMap((pin) => (pin.kind === 'item' ? [pin.key] : [])));

export const parsePinInput = (input: unknown) =>
  parseRequest(
    PinInputSchema,
    input,
    'Provide a chat, ticket or project and whether it is pinned.',
  );

/** Pins or unpins one chat, ticket or project and returns the pins the dashboard shows. */
export const setPin = async (options: PinOptions, { pin, pinned }: PinInput) => {
  const root = options.root();
  const pinnable = await options.pinnable();

  if (pinned && !present(pin, pinnable))
    throw new WorkflowControlError('stale', 'That chat, ticket or project is gone.');

  await root.commit(async (tx) => {
    const doc = await tx.doc(PinsDoc, root.id);
    const already = doc.pins.some((existing) => samePin(existing, pin));

    // Pinning again keeps its place.
    if (pinned && !already) doc.pins = [...doc.pins, pin];

    if (!pinned) doc.pins = doc.pins.filter((existing) => !samePin(existing, pin));
  }, options.context);

  return livePins(await readPins(options), pinnable);
};
