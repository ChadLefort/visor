import type { KeyEvent } from '@opentui/core';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { create } from 'zustand';

type Focus = { pane: boolean; ownsTab: boolean };

export const useFocusStore = create<Focus>()(() => ({ pane: true, ownsTab: false }));

export const isPaneFocused = () => useFocusStore.getState().pane;

export const focusPane = (pane: boolean) => useFocusStore.setState({ pane });

export const usePaneFocused = () => useFocusStore((state) => state.pane);

export const selectionColor = (hex: CliColors, active: boolean) =>
  active ? hex.primary : hex.muted;

// Without the kitty keyboard protocol Ctrl-H arrives as backspace's \b; Backspace itself sends DEL.
const isRailKey = (event: KeyEvent) =>
  (event.ctrl && event.name === 'h') || (event.name === 'backspace' && event.raw === '\b');

export const isPaneKey = (event: KeyEvent) => event.ctrl && event.name === 'l';

export const claimTab = () => {
  useFocusStore.setState({ ownsTab: true });

  return () => useFocusStore.setState({ ownsTab: false });
};

export const leavesPane = (event: KeyEvent) =>
  isRailKey(event) || (event.name === 'tab' && !useFocusStore.getState().ownsTab);

export const isShellKey = (event: KeyEvent) => leavesPane(event) || isPaneKey(event);
