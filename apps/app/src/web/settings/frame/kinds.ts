import type { FrameEntityOption } from '@visor/shared/frame';
import { readingText } from '@visor/shared/frame-format';
import {
  ArrowUpDown,
  Bot,
  CircleDot,
  Fan,
  Gauge,
  Lightbulb,
  Lock,
  type LucideIcon,
  ShieldCheck,
  Sparkles,
  Thermometer,
  ToggleRight,
  Tv,
  User,
  Video,
} from 'lucide-react';

type Kind = FrameEntityOption['kind'];

/** Each kind's name and icon, as Settings, Frame shows it. */
export const KINDS: Record<Kind, { label: string; icon: LucideIcon }> = {
  light: { label: 'Light', icon: Lightbulb },
  switch: { label: 'Switch', icon: ToggleRight },
  fan: { label: 'Fan', icon: Fan },
  climate: { label: 'Climate', icon: Thermometer },
  lock: { label: 'Lock', icon: Lock },
  cover: { label: 'Cover', icon: ArrowUpDown },
  media: { label: 'Media', icon: Tv },
  scene: { label: 'Scene', icon: Sparkles },
  sensor: { label: 'Sensor', icon: Gauge },
  binary_sensor: { label: 'Sensor', icon: CircleDot },
  camera: { label: 'Camera', icon: Video },
  vacuum: { label: 'Vacuum', icon: Bot },
  alarm: { label: 'Alarm', icon: ShieldCheck },
  person: { label: 'Person', icon: User },
};

/** A state as a short phrase, like On, 72° or Unavailable. */
export const stateText = ({ state, unit }: Pick<FrameEntityOption, 'state' | 'unit'>) => {
  if (!state) return undefined;

  const words = state.replaceAll('_', ' ');
  const text = words.charAt(0).toUpperCase() + words.slice(1);

  return unit ? readingText(state, unit) : text;
};
