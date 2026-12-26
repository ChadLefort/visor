import { definition } from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import type { LucideIcon } from 'lucide-react';

export const paneCommand = (action: KeyAction, icon: LucideIcon, run: () => void): Command => ({
  id: action,
  label: definition(action).label,
  icon,
  keys: action,
  underDialogs: false,
  early: true,
  run,
});
