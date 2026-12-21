import { chatHarnessForProgram, chatHarnessInfo } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';

const SETTLE_MS = 300;

const TRAIL_MS = 1000;

const FOLLOW_MS = 2000;

const QUIET_MS = 2000;

const ENDS_COMMAND = ['\r', '\n', '\u0003', '\u0004'];

const NO_HARNESS: TerminalChatStatus = { harness: null };

const statusOf = (program: string | undefined): TerminalChatStatus => {
  const harness = program ? chatHarnessForProgram(program) : null;

  if (!harness) return NO_HARNESS;

  const { mark, name, interrupt } = chatHarnessInfo(harness);

  return { harness, mark, name, interrupt };
};

export const createHarnessWatch = <Found extends { program: string }>(
  detect: () => Promise<Found | undefined>,
  publish: (status: TerminalChatStatus) => void,
  seen: (found: Found | undefined) => void = () => {},
) => {
  let current: TerminalChatStatus | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let outputAt = -Infinity;
  let followUntil = -Infinity;
  let pinned = false;
  // Only the newest detection answers, so a slow older one can't overwrite it.
  let started = 0;

  const change = (status: TerminalChatStatus) => {
    if (current?.harness === status.harness) return;

    current = status;
    publish(status);
  };

  const run = async () => {
    const mine = ++started;
    const found = await detect().catch(() => undefined);

    if (mine !== started) return;

    seen(found);
    change(statusOf(found?.program));
  };

  const schedule = (delay = SETTLE_MS) => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      pinned = false;
      void run();
    }, delay);
  };

  const follow = () => {
    followUntil = Date.now() + FOLLOW_MS;
    pinned = true;
    schedule();
  };

  return {
    current: () => current,
    input: (data: string) => {
      if (ENDS_COMMAND.some((key) => data.includes(key))) follow();
    },
    output: () => {
      const now = Date.now();

      // oxlint-disable-next-line visor/comments -- streaming PTY programs emit continuously from start and exit without a keypress
      // A program that prints from its start would put its first look off for as long as it runs, so
      // that look stays where it is. One that printed all along ends without a key, so its last
      // output is looked at too.
      if (now - outputAt >= QUIET_MS) follow();
      else if (!pinned) schedule(now < followUntil ? SETTLE_MS : TRAIL_MS);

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
