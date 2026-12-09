const LABELS = {
  normal: 'NORMAL',
  insert: 'INSERT',
  visual: 'VISUAL',
  'visual-line': 'V-LINE',
  search: 'SEARCH',
  command: 'COMMAND',
} as const;

export type VimModeName = keyof typeof LABELS;

export const vimModeLabel = (mode: VimModeName) => LABELS[mode];
