import type { NeedsYouItem } from '@visor/shared/needs-you';
import { GoogleIcon } from '@visor/ui/BrandIcons';
import {
  CalendarDays,
  CheckSquare,
  Cpu,
  GitPullRequest,
  House,
  Server,
  SquareKanban,
} from 'lucide-react';
import type { FC } from 'react';

import { CALENDAR_ICON_TABLE, calendarLook } from '@/web/calendar/calendar-style';
import { useCalendars } from '@/web/calendar/hooks';
import { useReadable } from '@/web/calendar/useReadable';

import './assets/needs-you.css';

type CalendarMarkProps = { calendar: { key: string; name: string }; className?: string };

// Another calendar's own icon in its color, as Calendar shows it, so its events don't blur together.
const CalendarMark: FC<CalendarMarkProps> = ({ calendar, className }) => {
  const info = useCalendars().data?.calendars.find((item) => item.key === calendar.key);
  const look = calendarLook(info ?? calendar, useReadable());
  const Icon = CALENDAR_ICON_TABLE[look.icon].icon;

  return <Icon size={15} className={className} style={{ color: look.color }} aria-hidden />;
};

type NeedKindIconProps = { kind: string; source?: string; className?: string };

/** The mark for a kind of row, and an event's source, which is all Show dismissed knows of one. */
export const NeedKindIcon: FC<NeedKindIconProps> = ({ kind, source, className }) => {
  const props = { size: 15, className, 'aria-hidden': true } as const;

  if (kind === 'event') {
    if (source === 'google') return <GoogleIcon {...props} />;

    return source === 'home-assistant' ? <House {...props} /> : <CalendarDays {...props} />;
  }

  if (kind === 'todo') return <CheckSquare {...props} />;

  if (kind === 'model') return <Cpu {...props} />;

  if (kind === 'server') return <Server {...props} />;

  return kind === 'jira' ? <SquareKanban {...props} /> : <GitPullRequest {...props} />;
};

type NeedIconProps = { item: Pick<NeedsYouItem, 'kind' | 'target'>; className?: string };

/** A Needs you row's mark: its calendar, the to-do box, Jira, a pull request, a model or a server. */
export const NeedIcon: FC<NeedIconProps> = ({ item: { kind, target }, className }) => {
  if (target.kind === 'event' && target.calendar)
    return <CalendarMark calendar={target.calendar} className={className} />;

  return (
    <NeedKindIcon
      kind={kind}
      source={target.kind === 'event' ? target.source : undefined}
      className={className}
    />
  );
};
