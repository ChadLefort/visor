import type { TerminalChatKey, TerminalChatKeyStep } from '@visor/shared/terminal/terminal-chat';

const KEY_BYTES = {
  enter: '\r',
  escape: '\u001b',
  'ctrl-c': '\u0003',
  down: '\u001b[B',
  space: ' ',
  tab: '\t',
} as const satisfies Record<TerminalChatKey, string>;

// Agent TUIs read what arrives together as one input: a Return sent with a paste is dropped, and a
// pasted path counts as an image only when it comes alone. So each step is a write of its own.
export const GAP_AFTER_MS = { paste: 150, key: 60 } as const satisfies Record<
  TerminalChatKeyStep['kind'],
  number
>;

const isControl = (code: number) =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f);

const pasted = (text: string) =>
  Array.from(text.replaceAll('\r\n', '\n').replaceAll('\r', '\n'), (char) =>
    isControl(char.charCodeAt(0)) ? '' : char,
  ).join('');

export const encodeKeyStep = (step: TerminalChatKeyStep) =>
  step.kind === 'paste' ? `\u001b[200~${pasted(step.text)}\u001b[201~` : KEY_BYTES[step.key];

export type Pause = (ms: number) => Promise<unknown>;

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
