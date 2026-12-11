import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { PinPlaceSchema, placePin } from './pin-places';
import cases from './pin-places.fixtures.json';
import { PinSchema } from './pins';

const Pins = z.array(PinSchema);

test.each(cases.places)('shared fixture: $name', ({ pins, place, result }) => {
  expect(placePin(Pins.parse(pins), PinPlaceSchema.parse(place)) ?? null).toEqual(
    z.nullable(Pins).parse(result),
  );
});
