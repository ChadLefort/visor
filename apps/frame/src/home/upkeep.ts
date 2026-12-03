import { framePath } from '@visor/shared/frame/frame';
import { FrameVacuumUpkeepSchema } from '@visor/shared/frame/frame-vacuum';
import type { FrameVacuumPart, FrameVacuumUpkeep } from '@visor/shared/frame/frame-vacuum';

import { read } from '../data/read';

export const fetchVacuumUpkeep = (id: string, signal: AbortSignal): Promise<FrameVacuumUpkeep> =>
  read(framePath('vacuumUpkeep', { id }), FrameVacuumUpkeepSchema, signal);

const DUE_PERCENT = 15;

export const partDue = (part: FrameVacuumPart) =>
  part.percent !== undefined ? part.percent <= DUE_PERCENT : part.hours === 0;

const hoursText = (hours: number) =>
  `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10} h left`;

export const partText = (part: FrameVacuumPart) => {
  if (partDue(part)) return part.kind === 'sensor' ? 'Clean soon' : 'Replace soon';

  return part.hours === undefined ? `${part.percent ?? 0}% left` : hoursText(part.hours);
};

type Fact = NonNullable<FrameVacuumUpkeep['dock']>[number];

export const factText = (fact: Fact) => {
  if (fact.problem) return fact.on ? 'Check it' : 'Fine';

  return fact.on ? 'Attached' : 'Not attached';
};

export const factWants = (fact: Fact) => fact.problem === fact.on;

export const lengthText = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `${rest} min`;

  return rest ? `${hours} h ${rest} min` : `${hours} h`;
};

const count = new Intl.NumberFormat('en-US');

export const totalText = (value: number, unit?: string) =>
  unit ? `${count.format(value)} ${unit}` : count.format(value);

export const hoursSpan = (from: string, to: string) => `${twelve(from)} to ${twelve(to)}`;

const twelve = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const half = hour < 12 ? 'AM' : 'PM';

  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${half}`;
};
