import * as z from 'zod/mini';

import { moveWithin, PlaceSchema } from '../order/order';
import { PinSchema, samePin } from './pins';
import type { Pin } from './pins';

export const PinPlaceSchema = z.strictObject({
  pin: PinSchema,
  target: PinSchema,
  place: PlaceSchema,
});

export type PinPlace = z.infer<typeof PinPlaceSchema>;

const pinId = (pin: Pin) => (pin.kind === 'item' ? `item:${pin.key}` : `project:${pin.path}`);

export const placePin = (pins: readonly Pin[], { pin, target, place }: PinPlace) => {
  const pinned = pins.some((existing) => samePin(existing, pin)) ? pins : [...pins, pin];
  const byId = new Map(pinned.map((existing) => [pinId(existing), existing]));
  const next = moveWithin([[...byId.keys()]], pinId(pin), { target: pinId(target), place })?.[0];

  return next?.flatMap((id) => byId.get(id) ?? []);
};
