// oxlint-disable-next-line visor/comments -- Visor runs the visor it ships, never one on PATH: the compiled binary itself, or Bun on its entry
export const visorCommand = () =>
  Bun.main.startsWith('/$bunfs/') ? [process.execPath] : [process.execPath, Bun.main];
