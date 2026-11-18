import { crossfade } from '@visor/ui/disclosure-motion';
import { type LucideIcon, Maximize2, Minimize2, SquareTerminal } from 'lucide-react';

import type { useTerminalLayout } from '@/web/router/workspace-state';

type TerminalLayout = ReturnType<typeof useTerminalLayout>;

/** A layout toggle as its command, its toolbar button and its menu item all show it. */
export type LayoutToggle = { label: string; icon: LucideIcon; on: boolean; toggle: () => void };

export const terminalToggle = ([terminal, setTerminal]: TerminalLayout): LayoutToggle => ({
  label: terminal ? 'Hide terminal' : 'Show terminal',
  icon: SquareTerminal,
  on: Boolean(terminal),
  toggle: () => setTerminal(terminal ? undefined : 'open'),
});

export const focusToggle = (zen: boolean, setZen: (zen: boolean) => void): LayoutToggle => ({
  label: zen ? 'Exit focus conversation' : 'Focus conversation',
  icon: zen ? Minimize2 : Maximize2,
  on: zen,
  toggle: () => crossfade('focus', () => setZen(!zen)),
});
