import type { TerminalChatKey, TerminalChatKeyStep } from '@visor/shared/terminal-chat';

const KEY_BYTES = {
  enter: '\r',
  escape: '\x1b',
  'ctrl-c': '\x03',
  down: '\x1b[B',
  space: ' ',
  tab: '\t',
} as const satisfies Record<TerminalChatKey, string>;

// Agent TUIs read what arrives together as one input: a Return sent with a paste is dropped, and a
// pasted path counts as an image only when it comes alone. So each step is a write of its own.
const GAP_AFTER_MS = { paste: 150, key: 60 } as const satisfies Record<
  TerminalChatKeyStep['kind'],
  number
>;

// Pasted text can't end the bracketed paste early or send keys of its own.
const isControl = (code: number) =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f);

const pasted = (text: string) =>
  Array.from(text.replaceAll('\r\n', '\n').replaceAll('\r', '\n'), (char) =>
    isControl(char.charCodeAt(0)) ? '' : char,
  ).join('');

const encodeKeyStep = (step: TerminalChatKeyStep) =>
  step.kind === 'paste' ? `\x1b[200~${pasted(step.text)}\x1b[201~` : KEY_BYTES[step.key];

export type Pause = (ms: number) => Promise<unknown>;

/** Types `steps` into a terminal through `write`, one write per step, spaced for agent TUIs. */
export const writeKeySteps = async (
  write: (data: string) => unknown,
  steps: readonly TerminalChatKeyStep[],
  pause: Pause = (ms) => Bun.sleep(ms),
) => {
  for (const [index, step] of steps.entries()) {
    const previous = steps[index - 1];

    if (previous) await pause(GAP_AFTER_MS[previous.kind]);

    await write(encodeKeyStep(step));
  }
};
