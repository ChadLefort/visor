import { needMark } from '@visor/shared/needs-you/needs-you';
import type { NeedMark, NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { GithubIcon, GoogleIcon, JiraIcon } from '@visor/ui/marks/BrandIcons';
import { CalendarDays, CheckSquare, Cpu, House, Server } from 'lucide-react';
import type { ComponentType, FC } from 'react';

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

type MarkIconProps = { size?: number; className?: string; 'aria-hidden'?: boolean };

const MARK_ICONS: Record<NeedMark, ComponentType<MarkIconProps>> = {
  github: GithubIcon,
  jira: JiraIcon,
  google: GoogleIcon,
  home: House,
  calendar: CalendarDays,
  todo: CheckSquare,
  model: Cpu,
  server: Server,
};

type NeedMarkIconProps = { mark: NeedMark; className?: string };

export const NeedMarkIcon: FC<NeedMarkIconProps> = ({ mark, className }) => {
  const Icon = MARK_ICONS[mark];

  return <Icon size={15} className={className} aria-hidden />;
};

type NeedIconProps = { item: Pick<NeedsYouItem, 'kind' | 'target'>; className?: string };

export const NeedIcon: FC<NeedIconProps> = ({ item, className }) => {
  const { target } = item;

  if (target.kind === 'event' && target.calendar) {
    return <CalendarMark calendar={target.calendar} className={className} />;
  }

  return <NeedMarkIcon mark={needMark(item)} className={className} />;
};
