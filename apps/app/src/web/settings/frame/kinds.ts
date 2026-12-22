import { stateWords } from '@visor/frame-shared/devices/entity-text';
import { FRAME_ENTITY_KIND_LABELS } from '@visor/frame-shared/layout/editor';
import type { FrameEntityOption } from '@visor/frame-shared/wire/frame';
import {
  ArrowUpDown,
  Bot,
  CircleDot,
  Fan,
  Gauge,
  Lightbulb,
  Lock,
  ShieldCheck,
  Sparkles,
  Thermometer,
  ToggleRight,
  Tv,
  User,
  Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type Kind = FrameEntityOption['kind'];

export const KINDS: Record<Kind, { label: string; icon: LucideIcon }> = {
  light: { label: FRAME_ENTITY_KIND_LABELS.light, icon: Lightbulb },
  switch: { label: FRAME_ENTITY_KIND_LABELS.switch, icon: ToggleRight },
  fan: { label: FRAME_ENTITY_KIND_LABELS.fan, icon: Fan },
  climate: { label: FRAME_ENTITY_KIND_LABELS.climate, icon: Thermometer },
  lock: { label: FRAME_ENTITY_KIND_LABELS.lock, icon: Lock },
  cover: { label: FRAME_ENTITY_KIND_LABELS.cover, icon: ArrowUpDown },
  media: { label: FRAME_ENTITY_KIND_LABELS.media, icon: Tv },
  scene: { label: FRAME_ENTITY_KIND_LABELS.scene, icon: Sparkles },
  sensor: { label: FRAME_ENTITY_KIND_LABELS.sensor, icon: Gauge },
  binary_sensor: { label: FRAME_ENTITY_KIND_LABELS.binary_sensor, icon: CircleDot },
  camera: { label: FRAME_ENTITY_KIND_LABELS.camera, icon: Video },
  vacuum: { label: FRAME_ENTITY_KIND_LABELS.vacuum, icon: Bot },
  alarm: { label: FRAME_ENTITY_KIND_LABELS.alarm, icon: ShieldCheck },
  person: { label: FRAME_ENTITY_KIND_LABELS.person, icon: User },
};

export const stateText = ({
  kind,
  state,
  unit,
}: Partial<Pick<FrameEntityOption, 'kind' | 'state' | 'unit'>>) =>
  kind && state ? stateWords({ kind, state, unit }) : undefined;
