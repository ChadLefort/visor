import { definition } from '@visor/shared/navigation/keybindings';
import type { LeaderAction } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';

export const leaderCommand = (
  id: string,
  leader: LeaderAction,
  icon: Command['icon'],
  run: () => void,
): Command => ({ id, leader, label: definition(leader).label, icon, run });
