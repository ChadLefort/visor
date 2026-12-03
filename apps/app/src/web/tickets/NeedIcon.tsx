import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { GoogleIcon } from '@visor/ui/marks/BrandIcons';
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

import { CALENDAR_ICON_TABLE, calendarLook } from '~/web/calendar/calendar-style';
import { useCalendars } from '~/web/calendar/hooks';
import { useReadable } from '~/web/calendar/useReadable';

import './assets/needs-you.css';

type CalendarMarkProps = { calendar: { key: string; name: string }; className?: string };

const CalendarMark: FC<CalendarMarkProps> = ({ calendar, className }) => {
  const info = useCalendars().data?.calendars.find((item) => item.key === calendar.key);
  const look = calendarLook(info ?? calendar, useReadable());
  const Icon = CALENDAR_ICON_TABLE[look.icon].icon;

  return <Icon size={15} className={className} style={{ color: look.color }} aria-hidden />;
};

type NeedKindIconProps = { kind: string; source?: string; className?: string };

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

export const NeedIcon: FC<NeedIconProps> = ({ item: { kind, target }, className }) => {
  if (target.kind === 'event' && target.calendar) {
    return <CalendarMark calendar={target.calendar} className={className} />;
  }

  return (
    <NeedKindIcon
      kind={kind}
      source={target.kind === 'event' ? target.source : undefined}
      className={className}
    />
  );
};
