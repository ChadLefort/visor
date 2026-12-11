import { PinPlaceSchema, placePin } from '@visor/shared/home/pin-places';
import type { PinPlace } from '@visor/shared/home/pin-places';
import { PinInputSchema, samePin } from '@visor/shared/home/pins';
import type { Pin, PinInput } from '@visor/shared/home/pins';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

export const pinsDoc = ownerDoc<{ pins: Pin[] }>('durable.pins', () => ({ pins: [] }));

export type Pinnable = { keys: ReadonlySet<string>; projects: readonly string[] };

type PinOptions = FeatureContext & {
  pinnable: () => Promise<Pinnable>;
};

const present = (pin: Pin, { keys, projects }: Pinnable) =>
  pin.kind === 'item' ? keys.has(pin.key) : projects.includes(pin.path);

export const livePins = (pins: Pin[], pinnable: Pinnable) =>
  pins.filter((pin) => present(pin, pinnable));

export const readPins = async (store: FeatureContext) =>
  // A plain copy, so it still reads once the snapshot settles.
  ((await pinsDoc.read(store))?.pins ?? []).map((pin) => ({ ...pin }));

export const readPinnedKeys = async (feature: FeatureContext) =>
  new Set((await readPins(feature)).flatMap((pin) => (pin.kind === 'item' ? [pin.key] : [])));

export const parsePinInput = (input: unknown) =>
  parseRequest(
    PinInputSchema,
    input,
    'Provide a chat, ticket or project and whether it is pinned.',
  );

export const parsePinPlace = (input: unknown) =>
  parseRequest(PinPlaceSchema, input, 'Provide what to pin and the pin it goes next to.');

const gone = () => new RequestError('stale', 'That chat, ticket or project is gone.');

export const setPin = async (options: PinOptions, { pin, pinned }: PinInput) => {
  const pinnable = await options.pinnable();

  if (pinned && !present(pin, pinnable)) throw gone();

  await pinsDoc.write(options, (doc) => {
    const already = doc.pins.some((existing) => samePin(existing, pin));

    if (pinned && !already) doc.pins = [...doc.pins, pin];

    if (!pinned) doc.pins = doc.pins.filter((existing) => !samePin(existing, pin));
  });

  return livePins(await readPins(options), pinnable);
};

export const pinAt = async (options: PinOptions, place: PinPlace) => {
  const pinnable = await options.pinnable();

  if (!present(place.pin, pinnable) || !present(place.target, pinnable)) throw gone();

  await pinsDoc.write(options, (doc) => {
    const next = placePin(livePins(doc.pins, pinnable), place);

    if (!next) throw new RequestError('invalid-request', 'Place it next to another pin.');

    doc.pins = next;
  });

  return livePins(await readPins(options), pinnable);
};
