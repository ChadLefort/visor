import type { HomeCardKind } from '@visor/shared/home-cards';
import { Activity, Clock, CloudSun, type LucideIcon, ShieldCheck } from 'lucide-react';

import { VIEW_ICONS } from '@/web/views/view-icons';

export type HomeCardInfo = { title: string; icon: LucideIcon; hint: string };

/** Each card's name and icon, as its header and Customize Home show them. */
export const HOME_CARD_INFO: Record<HomeCardKind, HomeCardInfo> = {
  needs: { title: 'Needs you', icon: ShieldCheck, hint: "What's waiting on you" },
  today: { title: 'Today', icon: VIEW_ICONS.calendar, hint: 'The rest of the day' },
  todos: { title: 'To-dos', icon: VIEW_ICONS.todos, hint: 'Open ones, soonest first' },
  working: { title: 'Working', icon: Activity, hint: 'Agents and next crons' },
  weather: { title: 'Weather', icon: CloudSun, hint: 'Now, the hours or the days' },
  clock: { title: 'Clock', icon: Clock, hint: 'Time and date' },
  server: { title: 'Server', icon: VIEW_ICONS.servers, hint: 'One system from Beszel' },
  containers: {
    title: 'Busiest containers',
    icon: VIEW_ICONS.servers,
    hint: 'Across your servers',
  },
};
