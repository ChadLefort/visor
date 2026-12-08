import { HOME_CARD_LABELS } from '@visor/shared/home/home-cards';
import type { HomeCardKind } from '@visor/shared/home/home-cards';
import { Activity, Clock, CloudSun, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { VIEW_ICONS } from '~/web/views/view-icons';

export type HomeCardInfo = { title: string; icon: LucideIcon; hint: string };

export const HOME_CARD_INFO: Record<HomeCardKind, HomeCardInfo> = {
  needs: { ...HOME_CARD_LABELS.needs, icon: ShieldCheck },
  today: { ...HOME_CARD_LABELS.today, icon: VIEW_ICONS.calendar },
  todos: { ...HOME_CARD_LABELS.todos, icon: VIEW_ICONS.todos },
  working: { ...HOME_CARD_LABELS.working, icon: Activity },
  weather: { ...HOME_CARD_LABELS.weather, icon: CloudSun },
  clock: { ...HOME_CARD_LABELS.clock, icon: Clock },
  server: { ...HOME_CARD_LABELS.server, icon: VIEW_ICONS.servers },
  containers: { ...HOME_CARD_LABELS.containers, icon: VIEW_ICONS.servers },
};
