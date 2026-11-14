import type { CalendarIcon } from '@visor/shared/calendar-sources';
import { GoogleIcon } from '@visor/ui/BrandIcons';
import { AlarmClock, CalendarDays, CheckSquare, Clock, House } from 'lucide-react';
import type { FC } from 'react';

import type { CalendarItem } from './calendar-items';
import { CALENDAR_ICON_TABLE } from './calendar-style';

const KIND_ICONS = {
  event: CalendarDays,
  home: House,
  google: GoogleIcon,
  todo: CheckSquare,
  snoozed: AlarmClock,
  run: Clock,
};

type CalendarItemIconProps = { kind: CalendarItem['kind']; icon?: CalendarIcon; size?: number };

/** A kind's icon, or a Home Assistant or Google calendar's own. */
export const CalendarItemIcon: FC<CalendarItemIconProps> = ({ kind, icon, size = 16 }) => {
  const Icon = icon ? CALENDAR_ICON_TABLE[icon].icon : KIND_ICONS[kind];

  return <Icon size={size} aria-hidden="true" />;
};
