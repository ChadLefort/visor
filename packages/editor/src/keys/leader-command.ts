import { definition } from '@visor/shared/navigation/keybindings';
import type { LeaderAction } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import type { LucideIcon } from 'lucide-react';

export const leaderCommand = (
  id: string,
  leader: LeaderAction,
  icon: LucideIcon,
  run: () => void,
): Command => ({ id, leader, label: definition(leader).label, icon, run });
