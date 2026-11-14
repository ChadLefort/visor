import type { KeyEvent } from '@opentui/core';
import { type CliColors } from '@visor/cli-shared/theme/colors';
import { create } from 'zustand';

/** Whether keys go to the pane's view or to the rail, the section menu in a small terminal. */
export const useFocusStore = create<{ pane: boolean }>()(() => ({ pane: true }));

export const isPaneFocused = () => useFocusStore.getState().pane;

export const focusPane = (pane: boolean) => useFocusStore.setState({ pane });

/** Whether keys go to the pane, so its selection takes the accent rather than a quiet marker. */
export const usePaneFocused = () => useFocusStore((state) => state.pane);

/** A selection's mark: the accent where keys go, a quiet gray where they wait, like an inactive window. */
export const selectionColor = (hex: CliColors, active: boolean) =>
  active ? hex.primary : hex.muted;

// Without the kitty keyboard protocol Ctrl-H arrives as backspace's \b; Backspace itself sends DEL.
export const isRailKey = (event: KeyEvent) =>
  (event.ctrl && event.name === 'h') || (event.name === 'backspace' && event.raw === '\b');

export const isPaneKey = (event: KeyEvent) => event.ctrl && event.name === 'l';

/** Keys the shell keeps for moving between the rail and the pane. */
export const isShellKey = (event: KeyEvent) =>
  isRailKey(event) || isPaneKey(event) || event.name === 'tab';
