import * as z from 'zod/mini';

// What the frame's device screens fetch for one entity, apart from `frame.ts` so the stream's
// contract the idle page loads stays as small as it is.

const text = z.string().check(z.maxLength(200));

/**
 * A sensor's view goes back further than its card: 7 days in two-hour points or 30 days in
 * six-hour points, fetched for that one sensor from `/api/frame/home/history/:id/:days`.
 */
export const FRAME_SENSOR_RANGES = {
  7: { points: 84 },
  30: { points: 120 },
} as const;

export const FrameSensorDaysSchema = z.enum(['7', '30']);

export type FrameSensorDays = z.infer<typeof FrameSensorDaysSchema>;

/** One sensor's longer range: its unit and `[epochSeconds, value]` points, oldest first. */
export const FrameSensorHistorySchema = z.object({
  unit: z.optional(z.string().check(z.maxLength(20))),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .check(z.maxLength(FRAME_SENSOR_RANGES[30].points)),
});

export type FrameSensorHistory = z.infer<typeof FrameSensorHistorySchema>;

/** What a speaker plays next, as `/api/frame/home/media-queue/:id` answers, when it says. */
export const FrameMediaQueueSchema = z.object({
  items: z
    .array(
      z.object({
        title: text,
        artist: z.optional(text),
        /** Seconds. */
        duration: z.optional(z.number()),
      }),
    )
    .check(z.maxLength(10)),
});

export type FrameMediaQueue = z.infer<typeof FrameMediaQueueSchema>;
