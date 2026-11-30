export const COMPACT_WIDTH = 80;
export const COMPACT_HEIGHT = 20;

export const RAIL_WIDTH = 20;
export const RAIL_ICON_WIDTH = 7;

export const MARGIN = { x: 1, paneGap: 1 };

export type ShellLayout = 'rail' | 'statusline';

export const layoutFor = (width: number, height: number): ShellLayout =>
  width < COMPACT_WIDTH || height < COMPACT_HEIGHT ? 'statusline' : 'rail';
