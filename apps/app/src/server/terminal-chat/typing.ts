import type { TerminalChatKeyStep } from '@visor/shared/terminal/terminal-chat';

import { encodeKeyStep, GAP_AFTER_MS, writeKeySteps } from '~/server/terminals/key-steps';
import type { Pause } from '~/server/terminals/key-steps';

type Draft = () => Promise<string | undefined>;

export type Typist = {
  write: (data: string) => unknown;
  draft?: Draft;
  asking?: () => Promise<boolean>;
  taken?: () => boolean;
  pause: Pause;
};

export class TypingError extends Error {}

const POLL_MS = 50;
const STILL_MS = 200;
// oxlint-disable-next-line visor/comments
// A new session draws its input box only once it has started, and Claude Code reads a pasted
// image path before it shows the image. Either can take seconds.
const COMPOSER_MS = 5000;
// oxlint-disable-next-line visor/comments -- how Claude Code behaves in a long session or on a busy machine
// Claude Code can go seconds without redrawing and still take what was typed, all at once, when it
// gets to it. The last wait is for that: giving up early reports a message that arrives as lost.
const PASTE_MS = 10_000;
const ENTER_WAITS_MS = [1500, 1500, 8000];

const isEnter = (step: TerminalChatKeyStep) => step.kind === 'key' && step.key === 'enter';

const left = async (
  { draft, taken, pause }: Pick<Typist, 'taken' | 'pause'> & { draft: Draft },
  message: string,
  ms: number,
) => {
  for (let waited = 0; ; waited += POLL_MS) {
    if (taken?.() || (await draft()) !== message) return true;

    if (waited >= ms) return false;

    await pause(POLL_MS);
  }
};

const changed = async (draft: Draft, from: string | undefined, ms: number, pause: Pause) => {
  let shown = from;
  let still = 0;

  for (let waited = 0; waited < ms; waited += POLL_MS) {
    await pause(POLL_MS);

    const now = await draft();

    still = now === shown ? still + POLL_MS : 0;
    shown = now;

    if (shown !== from && still >= STILL_MS) break;
  }

  return shown;
};

const ASKING = 'The agent is asking something in its terminal. Answer that first.';

const drawnBox = async (draft: Draft, asking: Typist['asking'], pause: Pause) => {
  for (let waited = 0; ; waited += POLL_MS) {
    const shown = await draft();

    if (shown !== undefined || waited >= COMPOSER_MS) return shown;

    if (await asking?.()) throw new TypingError(ASKING);

    await pause(POLL_MS);
  }
};

const bare = (text: string) => text.replaceAll(/\s+/g, '');

const alreadyIn = (box: string | undefined, body: readonly TerminalChatKeyStep[]) => {
  const [only, ...others] = body;

  return (
    box !== undefined &&
    others.length === 0 &&
    only?.kind === 'paste' &&
    bare(box) === bare(only.text)
  );
};

// oxlint-disable-next-line visor/comments -- how agent TUIs take input
// Agent TUIs drop a Return that lands while they still handle a paste, and Claude Code puts a pasted
// path in only once it has read the file, after anything typed meanwhile. So where the agent's input
// box can be read, each paste waits to show there, and Return counts once the box stops showing the
// message. Claude Code can put a hint such as "Press up to edit queued messages" in the emptied box.
// A paste that never shows went to a menu, where Return would pick whatever has focus. One that shows
// only after its send failed is still in the box at the next try, which then adds nothing to it.
export const typeSteps = async (
  { write, draft, asking, taken, pause }: Typist,
  steps: readonly TerminalChatKeyStep[],
) => {
  const last = steps.at(-1);
  const body = steps.slice(0, -1);

  if (!draft || !last || !isEnter(last) || body.length === 0 || body.some(isEnter)) {
    return writeKeySteps(write, steps, pause);
  }

  const before = await drawnBox(draft, asking, pause);
  const waiting = alreadyIn(before, body);
  let shown = before;

  for (const step of waiting ? [] : body) {
    await write(encodeKeyStep(step));

    if (step.kind === 'paste') {
      shown = await changed(draft, shown, PASTE_MS, pause);
    } else {
      await pause(GAP_AFTER_MS.key);
      shown = await draft();
    }
  }

  if (shown === undefined) throw new TypingError(ASKING);

  if (!shown || (shown === before && !waiting)) {
    throw new TypingError("The agent's input box didn't take the message.");
  }

  for (const ms of ENTER_WAITS_MS) {
    await write(encodeKeyStep(last));

    if (await left({ draft, taken, pause }, shown, ms)) return;
  }

  throw new TypingError("The agent didn't take the message. It's still in its input box.");
};
