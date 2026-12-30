// oxlint-disable-next-line visor/comments -- Nerd Font icons are surrogate pairs drawn in one cell, which padEnd would count as two
export const markWithin = (icon: string, cells: number) =>
  icon + ' '.repeat(Math.max(1, cells - Bun.stringWidth(icon)));
