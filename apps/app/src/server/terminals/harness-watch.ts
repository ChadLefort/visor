import { chatHarnessForProgram, chatHarnessInfo } from '@visor/shared/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal-harness';

/** How long output must pause before a look, so it sees the program once it has started or quit. */
const SETTLE_MS = 300;

/**
 * How long after a trigger each burst of output gets a look of its own, for a program slow to start
 * or quit, like an agent that prints its goodbye and then saves its session.
 */
const FOLLOW_MS = 2_000;

/** Output after this long without any may come from a program that started or ended on its own. */
const QUIET_MS = 2_000;

/** Enter, and Ctrl-C and Ctrl-D, which end most programs without one. */
const ENDS_COMMAND = ['\r', '\n', '\u0003', '\u0004'];

const NO_HARNESS: TerminalChatStatus = { harness: null };

const statusOf = (program: string | undefined): TerminalChatStatus => {
  const harness = program ? chatHarnessForProgram(program) : null;

  if (!harness) return NO_HARNESS;

  const { mark, name, interrupt } = chatHarnessInfo(harness);

  return { harness, mark, name, interrupt };
};

export const createHarnessWatch = (
  detect: () => Promise<string | undefined>,
  publish: (status: TerminalChatStatus) => void,
) => {
  let current: TerminalChatStatus | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let outputAt = -Infinity;
  let followUntil = -Infinity;
  // Only the newest detection answers, so a slow older one can't overwrite it.
  let started = 0;

  const change = (status: TerminalChatStatus) => {
    if (current?.harness === status.harness) return;

    current = status;
    publish(status);
  };

  const run = async () => {
    const mine = ++started;
    const program = await detect().catch(() => undefined);

    if (mine === started) change(statusOf(program));
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), SETTLE_MS);
  };

  const follow = () => {
    followUntil = Date.now() + FOLLOW_MS;
    schedule();
  };

  return {
    current: () => current,
    input: (data: string) => {
      if (ENDS_COMMAND.some((key) => data.includes(key))) follow();
    },
    output: () => {
      const now = Date.now();

      if (now - outputAt >= QUIET_MS) follow();
      else if (now < followUntil) schedule();

      outputAt = now;
    },
    ended: () => {
      clearTimeout(timer);
      started++;
      change(NO_HARNESS);
    },
  };
};

export type HarnessWatch = ReturnType<typeof createHarnessWatch>;
