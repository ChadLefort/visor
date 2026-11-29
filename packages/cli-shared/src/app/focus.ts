import type { KeyEvent } from '@opentui/core';
import { type CliColors } from '@visor/cli-shared/theme/colors';
import { create } from 'zustand';

/** Whether keys go to the pane's view or to the rail, the section menu in a small terminal. */
export const useFocusStore = create<{ pane: boolean }>()(() => ({ pane: true }));

export const isPaneFocused = () => useFocusStore.getState().pane;

export const focusPane = (pane: boolean) => useFocusStore.setState({ pane });

export const usePaneFocused = () => useFocusStore((state) => state.pane);

export const selectionColor = (hex: CliColors, active: boolean) =>
  active ? hex.primary : hex.muted;

// Without the kitty keyboard protocol Ctrl-H arrives as backspace's \b; Backspace itself sends DEL.
export const isRailKey = (event: KeyEvent) =>
  (event.ctrl && event.name === 'h') || (event.name === 'backspace' && event.raw === '\b');

export const isPaneKey = (event: KeyEvent) => event.ctrl && event.name === 'l';

export const isShellKey = (event: KeyEvent) =>
  isRailKey(event) || isPaneKey(event) || event.name === 'tab';
