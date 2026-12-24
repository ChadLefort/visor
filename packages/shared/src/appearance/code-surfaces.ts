import { contrast, mixHex, readablePalette } from './themes';
import type { Theme } from './themes';

const LINE_TINT = { dark: 0.2, light: 0.12 };
const SELECTED_TINT = 0.25;

export const TERMINAL_LINE_TINT = 0.17;
export const PHONE_LINE_TINT = 0.13;

const INK = { dark: '#ffffff', light: '#000000' };
const PAPER = { dark: '#000000', light: '#ffffff' };

const LIGHT_HIGHLIGHT_ROOM = 14;

const STEP = 0.01;

const fadeUntil = (reads: (color: string) => boolean, at: (share: number) => string) => {
  let share = 0;

  while (!reads(at(share)) && share < 1) share = Math.min(1, share + STEP);

  return at(share);
};

/**
 * Every background code is drawn on, from the theme's palette. A changed word and a selected line
 * leave as much room for text as the added and removed lines do, so one set of code colors reads
 * on all of them.
 */
export const codeSurfaces = (theme: Pick<Theme, 'palette' | 'scheme'>) => {
  const { scheme } = theme;
  const { bg, panel, panelDark, green, red, orange } = readablePalette(theme);
  const added = mixHex(panel, green, LINE_TINT[scheme]);
  const removed = mixHex(panel, red, LINE_TINT[scheme]);

  const room = Math.min(
    LIGHT_HIGHLIGHT_ROOM,
    contrast(INK[scheme], added),
    contrast(INK[scheme], removed),
  );

  const roomy = (color: string) => contrast(INK[scheme], color) >= room;
  const word = (color: string) => fadeUntil(roomy, (share) => mixHex(color, PAPER[scheme], share));

  return {
    bg,
    panel,
    panelDark,
    added,
    removed,
    phoneAdded: mixHex(bg, green, PHONE_LINE_TINT),
    phoneRemoved: mixHex(bg, red, PHONE_LINE_TINT),
    terminalAdded: mixHex(panelDark, green, TERMINAL_LINE_TINT),
    terminalRemoved: mixHex(panelDark, red, TERMINAL_LINE_TINT),
    addedWord: word(green),
    removedWord: word(red),
    selected: fadeUntil(roomy, (share) => mixHex(panel, orange, SELECTED_TINT * (1 - share))),
  };
};
