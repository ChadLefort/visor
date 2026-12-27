import type { BotKind } from '@visor/shared/bot/overview';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
import type { IconComponent } from '@visor/ui/marks/BrandIcons';
import { AudioLines, CalendarClock, HeartPulse } from 'lucide-react';

export const KIND_ICONS = {
  heartbeat: HeartPulse,
  cron: CalendarClock,
  discord: DiscordIcon,
  voice: AudioLines,
} satisfies Record<BotKind, IconComponent>;
