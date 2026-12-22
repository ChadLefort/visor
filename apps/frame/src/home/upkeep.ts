import { FrameVacuumUpkeepSchema } from '@visor/frame-shared/devices/vacuum';
import type { FrameVacuumUpkeep } from '@visor/frame-shared/devices/vacuum';
import { framePath } from '@visor/frame-shared/wire/frame';

import { read } from '../data/read';

export const fetchVacuumUpkeep = (id: string, signal: AbortSignal): Promise<FrameVacuumUpkeep> =>
  read(framePath('vacuumUpkeep', { id }), FrameVacuumUpkeepSchema, signal);
