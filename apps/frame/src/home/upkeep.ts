import { framePath } from '@visor/shared/frame/frame';
import { FrameVacuumUpkeepSchema } from '@visor/shared/frame/frame-vacuum';
import type { FrameVacuumUpkeep } from '@visor/shared/frame/frame-vacuum';

import { read } from '../data/read';

export const fetchVacuumUpkeep = (id: string, signal: AbortSignal): Promise<FrameVacuumUpkeep> =>
  read(framePath('vacuumUpkeep', { id }), FrameVacuumUpkeepSchema, signal);
