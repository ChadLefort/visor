import * as z from 'zod/mini';

/**
 * A pinned vacuum's upkeep and history, at `GET /api/frame/home/vacuum-upkeep/:id`, read from the
 * entities on its device. Each part is there only when the vacuum reports it: its parts from its
 * consumable sensors, the dock's from its binary sensors, its errors from its error sensors, Do Not
 * Disturb and its voice from its switch and number, and its cleans from Home Assistant's history.
 */

const id = z.string().check(z.minLength(1), z.maxLength(200));
const text = z.string().check(z.maxLength(120));
const instant = z.string().check(z.maxLength(40));
const clock = z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/));

/** What a part is, for its icon and whether it's cleaned or replaced. */
export const FrameVacuumPartKindSchema = z.enum(['brush', 'filter', 'sensor', 'mop', 'other']);

export const FrameVacuumPartSchema = z.object({
  id,
  name: text,
  kind: FrameVacuumPartKindSchema,
  /** Hours left, from a sensor that counts down time. */
  hours: z.optional(z.number().check(z.minimum(0))),
  /** How much of its life is left, 0 to 100: the sensor's own percent, else its hours of a known life. */
  percent: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
});

/** A fact about the dock or what's fitted, like the water tank attached or the mop. */
export const FrameVacuumFactSchema = z.object({
  id,
  name: text,
  /** Whether it's on, as Home Assistant's binary sensor says. */
  on: z.boolean(),
  /** A problem sensor, where on means something needs doing. */
  problem: z.boolean(),
});

export const FrameVacuumCleanSchema = z.object({
  /** When it set off. */
  at: instant,
  /** Minutes it spent cleaning, pauses and the way home left out. */
  minutes: z.number().check(z.minimum(0)),
});

export const FrameVacuumUpkeepSchema = z.object({
  parts: z.optional(z.array(FrameVacuumPartSchema).check(z.maxLength(12))),
  dock: z.optional(z.array(FrameVacuumFactSchema).check(z.maxLength(8))),
  /** What's wrong now, in Home Assistant's words; empty when its error sensors report none. */
  errors: z.optional(z.array(text).check(z.maxLength(4))),
  /** Do Not Disturb: its switch, whether it's on, and its hours when the vacuum reports them. */
  quiet: z.optional(
    z.object({ id, on: z.boolean(), from: z.optional(clock), to: z.optional(clock) }),
  ),
  /** Its voice's volume and the range its number takes. */
  volume: z.optional(
    z.object({ id, value: z.number(), min: z.number(), max: z.number(), step: z.number() }),
  ),
  /** Its lifetime totals, each when it reports it. */
  totals: z.optional(
    z.object({
      cleans: z.optional(z.number()),
      hours: z.optional(z.number()),
      area: z.optional(z.number()),
      areaUnit: z.optional(z.string().check(z.maxLength(20))),
    }),
  ),
  /** Its last cleans in the past week, newest first. */
  cleans: z.optional(z.array(FrameVacuumCleanSchema).check(z.maxLength(10))),
});

export type FrameVacuumPart = z.infer<typeof FrameVacuumPartSchema>;

export type FrameVacuumUpkeep = z.infer<typeof FrameVacuumUpkeepSchema>;

const MapPointSchema = z.object({ x: z.number(), y: z.number() });

/**
 * A vacuum's map for the frame to draw, from Home Assistant's map image, at
 * `GET /api/frame/home/vacuum-map/:id`: `rows` of run-length coded cells (`12.3#40a`: `.` outside,
 * `#` wall, a letter the room with that `letter`), its rooms with the cell their names go on and the
 * area each cleans, and the robot's cell. `version` changes whenever Home Assistant's map does.
 */
export const FrameVacuumMapSchema = z.object({
  version: z.string().check(z.maxLength(80)),
  width: z.int().check(z.minimum(1), z.maximum(400)),
  height: z.int().check(z.minimum(1), z.maximum(400)),
  rows: z.array(z.string().check(z.maxLength(4000))).check(z.maxLength(400)),
  rooms: z
    .array(
      z.object({
        letter: z.string().check(z.length(1)),
        name: z.string().check(z.maxLength(200)),
        area: z.optional(id),
        x: z.number(),
        y: z.number(),
      }),
    )
    .check(z.maxLength(52)),
  robot: z.optional(MapPointSchema),
  /** Whether a rectangle drawn on it can be cleaned, as Roborock's zoned cleaning does. */
  zones: z.optional(z.boolean()),
});

export type FrameVacuumMap = z.infer<typeof FrameVacuumMapSchema>;
