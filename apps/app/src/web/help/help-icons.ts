import type { HelpLinkId } from '@visor/shared/help/help-links';
import { BookOpen, Bug, ScrollText, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const HELP_ICONS: Record<HelpLinkId, LucideIcon> = {
  docs: BookOpen,
  releases: ScrollText,
  problem: Bug,
  privacy: ShieldCheck,
};
