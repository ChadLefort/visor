import * as z from 'zod/mini';

import {
  SERVER_TEXT_MAX,
  ServerContainerSchema,
  ServerSeriesSchema,
  ServerSystemSchema,
} from './integrations/beszel-system';

/** How many of the busiest containers, across every system, the frame shows. */
export const FRAME_BUSY_CONTAINERS = 8;

/** How many systems the frame's section holds; the server sends no more. */
export const FRAME_SYSTEMS_MAX = 32;

/**
 * Beszel's systems for the frame's server cards: each as it stands, with its last hour for the
 * charts a tap opens, and the busiest containers across them all. Empty until Beszel is connected.
 */
export const FrameServersSchema = z.object({
  connected: z.boolean(),
  systems: z
    .array(z.object({ ...ServerSystemSchema.shape, history: ServerSeriesSchema }))
    .check(z.maxLength(FRAME_SYSTEMS_MAX)),
  containers: z
    .array(
      z.object({
        ...ServerContainerSchema.shape,
        /** The system's name. */
        system: z.string().check(z.maxLength(SERVER_TEXT_MAX)),
      }),
    )
    .check(z.maxLength(FRAME_BUSY_CONTAINERS)),
});

export type FrameServers = z.infer<typeof FrameServersSchema>;

export type FrameServer = FrameServers['systems'][number];

export const NO_FRAME_SERVERS: FrameServers = { connected: false, systems: [], containers: [] };
