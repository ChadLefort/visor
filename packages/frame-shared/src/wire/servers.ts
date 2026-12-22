import {
  BUSY_CONTAINERS,
  BusyContainerSchema,
  ServerSeriesSchema,
  ServerSystemSchema,
} from '@visor/shared/integrations/beszel-system';
import * as z from 'zod/mini';

export const FRAME_SYSTEMS_MAX = 32;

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
