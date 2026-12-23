import type { TerminalChatKeyStep } from '@visor/shared/terminal/terminal-chat';

import { encodeKeyStep, GAP_AFTER_MS, writeKeySteps } from '~/server/terminals/key-steps';
import type { Pause } from '~/server/terminals/key-steps';

type Draft = () => Promise<string | undefined>;

export type Typist = {
  write: (data: string) => unknown;
  draft?: Draft;
  asking?: () => Promise<boolean>;
  pause: Pause;
};

const POLL_MS = 50;
const STILL_MS = 200;
// oxlint-disable-next-line visor/comments
// A new session draws its input box only once it has started, and Claude Code reads a pasted
// image path before it shows the image. Either can take seconds.
const COMPOSER_MS = 5000;
const PASTE_MS = 3000;
const ENTER_MS = 1500;
const ENTER_TRIES = 3;

const isEnter = (step: TerminalChatKeyStep) => step.kind === 'key' && step.key === 'enter';

const waitFor = async (
  draft: Draft,
  done: (shown: string | undefined) => boolean,
  ms: number,
  pause: Pause,
) => {
  for (let waited = 0; ; waited += POLL_MS) {
    const shown = await draft();

    if (done(shown) || waited >= ms) return shown;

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

    if (await asking?.()) throw new Error(ASKING);

    await pause(POLL_MS);
  }
};

// oxlint-disable-next-line visor/comments -- how agent TUIs take input
// Agent TUIs drop a Return that lands while they still handle a paste, and Claude Code puts a pasted
// path in only once it has read the file, after anything typed meanwhile. So where the agent's input
// box can be read, each paste waits to show there, and Return counts once the box stops showing the
// message. Claude Code can put a hint such as "Press up to edit queued messages" in the emptied box.
// A paste that never shows went to a menu, where Return would pick whatever has focus.
export const typeSteps = async (
  { write, draft, asking, pause }: Typist,
  steps: readonly TerminalChatKeyStep[],
) => {
  const last = steps.at(-1);
  const body = steps.slice(0, -1);

  if (!draft || !last || !isEnter(last) || body.length === 0 || body.some(isEnter)) {
    return writeKeySteps(write, steps, pause);
  }

  const before = await drawnBox(draft, asking, pause);
  let shown = before;

  for (const step of body) {
    await write(encodeKeyStep(step));

    if (step.kind === 'paste') {
      shown = await changed(draft, shown, PASTE_MS, pause);
    } else {
      await pause(GAP_AFTER_MS.key);
      shown = await draft();
    }
  }

  if (shown === undefined) throw new Error(ASKING);

  if (!shown || shown === before) throw new Error("The agent's input box didn't take the message.");

  for (let tries = 0; tries < ENTER_TRIES; tries += 1) {
    await write(encodeKeyStep(last));

    const after = await waitFor(draft, (box) => !box || box !== shown, ENTER_MS, pause);

    if (!after || after !== shown) return;
  }

  throw new Error("The agent didn't take the message. It's still in its input box.");
};
