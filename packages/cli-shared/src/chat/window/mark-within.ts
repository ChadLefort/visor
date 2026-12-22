// oxlint-disable-next-line visor/comments -- Nerd Font glyphs are surrogate pairs
// Nerd Font icons are two characters in one cell, which padEnd would count as two.
export const markWithin = (icon: string, cells: number) =>
  icon + ' '.repeat(Math.max(1, cells - Bun.stringWidth(icon)));
