/** Below this many columns or rows the rail would squeeze the pane, so the shell turns into a menu. */
export const COMPACT_WIDTH = 80;
export const COMPACT_HEIGHT = 20;

// Both widths count the rail's divider and the column before it. Nerd Font icons get two columns,
// since many draw that wide.
export const RAIL_WIDTH = 19;
export const RAIL_ICON_WIDTH = 6;

export const MARGIN = { x: 1, paneGap: 1 };

export type ShellLayout = 'rail' | 'statusline';

export const layoutFor = (width: number, height: number): ShellLayout =>
  width < COMPACT_WIDTH || height < COMPACT_HEIGHT ? 'statusline' : 'rail';
