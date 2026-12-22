import type { FrameCard, FrameCardKind, FrameEntityOption } from '@visor/frame-shared/wire/frame';
import {
  Activity,
  CalendarDays,
  Clock,
  Container,
  ListTodo,
  Server,
  ShieldAlert,
  Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FC } from 'react';

import { FrameIcon, WeatherIcon } from './FrameIcon';
import { KINDS } from './kinds';

const CARD_ICONS: Partial<Record<FrameCardKind, LucideIcon>> = {
  needs: ShieldAlert,
  events: CalendarDays,
  calendar: CalendarDays,
  working: Activity,
  todos: ListTodo,
  clock: Clock,
  camera: Video,
  server: Server,
  containers: Container,
};

type CardIconProps = {
  card: Pick<FrameCard, 'kind' | 'icon'>;
  kind?: FrameEntityOption['kind'];
  /** The weather's condition now, which a weather card's icon shows in its color. */
  condition?: string;
  size?: number;
};

/** A card's icon: the owner's choice, else its entity's kind, the weather, or what it shows. */
export const CardIcon: FC<CardIconProps> = ({ card, kind, condition, size = 14 }) => {
  if (card.icon) return <FrameIcon name={card.icon} size={size} />;

  if (card.kind.startsWith('weather-')) {
    return <WeatherIcon condition={condition ?? 'partlycloudy'} size={size} />;
  }

  const Icon =
    card.kind === 'entity' ? KINDS[kind ?? 'switch'].icon : (CARD_ICONS[card.kind] ?? Clock);

  return <Icon size={size} aria-hidden="true" />;
};
