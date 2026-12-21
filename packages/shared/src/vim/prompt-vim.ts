export const PROMPT_MODES = ['insert', 'normal', 'visual', 'visual-line'] as const;

export type PromptMode = (typeof PROMPT_MODES)[number];

export const PROMPT_KEYS = {
  escape: 'Escape',
  enter: 'Enter',
  backspace: 'Backspace',
  down: 'ArrowDown',
  up: 'ArrowUp',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  leave: '<C-[>',
  redo: '<C-r>',
} as const;
