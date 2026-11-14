import { framePath } from '@visor/shared/frame';
import {
  type FrameVacuumPart,
  type FrameVacuumUpkeep,
  FrameVacuumUpkeepSchema,
} from '@visor/shared/frame-vacuum';

import { read } from '../data/read';

/** A pinned vacuum's upkeep: its parts, the dock, errors, its settings and its last cleans. */
export const fetchVacuumUpkeep = (id: string, signal: AbortSignal): Promise<FrameVacuumUpkeep> =>
  read(framePath('vacuumUpkeep', { id }), FrameVacuumUpkeepSchema, signal);

/** At or under this much of its life left, a part says it's due. */
export const DUE_PERCENT = 15;

/** Whether a part is due a clean or a new one. */
export const partDue = (part: FrameVacuumPart) =>
  part.percent !== undefined ? part.percent <= DUE_PERCENT : part.hours === 0;

const hoursText = (hours: number) =>
  `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10} h left`;

/**
 * What a part has left: "212 h left" or "43% left"; due, "Clean soon" for the sensors, which are
 * wiped, or "Replace soon" for the rest.
 */
export const partText = (part: FrameVacuumPart) => {
  if (partDue(part)) return part.kind === 'sensor' ? 'Clean soon' : 'Replace soon';

  return part.hours === undefined ? `${part.percent ?? 0}% left` : hoursText(part.hours);
};

type Fact = NonNullable<FrameVacuumUpkeep['dock']>[number];

/** A dock fact's state: a problem sensor is "Fine" or "Check it", the rest "Attached" or "Not attached". */
export const factText = (fact: Fact) => {
  if (fact.problem) return fact.on ? 'Check it' : 'Fine';

  return fact.on ? 'Attached' : 'Not attached';
};

/** Whether a fact wants doing: a problem that's on, or something that isn't fitted. */
export const factWants = (fact: Fact) => fact.problem === fact.on;

/** "46 min", "1 h 32 min" or "2 h". */
export const lengthText = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `${rest} min`;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const count = new Intl.NumberFormat('en-US');

/** A lifetime total as its stat says it, like "6,240 m²". */
export const totalText = (value: number, unit?: string) =>
  unit ? `${count.format(value)} ${unit}` : count.format(value);

/** "10:00 PM to 8:00 AM" from 24-hour times. */
export const hoursSpan = (from: string, to: string) => `${twelve(from)} to ${twelve(to)}`;

const twelve = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const half = hour < 12 ? 'AM' : 'PM';

  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${half}`;
};
