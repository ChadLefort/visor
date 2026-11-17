import * as z from 'zod/mini';

import {
  BUSY_CONTAINERS,
  BusyContainerSchema,
  ServerSeriesSchema,
  ServerSystemSchema,
} from './integrations/beszel-system';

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
  containers: z.array(BusyContainerSchema).check(z.maxLength(BUSY_CONTAINERS)),
});

export type FrameServers = z.infer<typeof FrameServersSchema>;

export type FrameServer = FrameServers['systems'][number];

export const NO_FRAME_SERVERS: FrameServers = { connected: false, systems: [], containers: [] };
