import type { KeyEvent } from '@opentui/core';
import { flushSync } from '@opentui/react';

// oxlint-disable-next-line visor/comments -- a terminal sends keys typed fast in one read
/** Draws what a key did before the next key of the same read is heard, and ends a key that was taken. */
export const endKey = (event: KeyEvent, take: () => boolean) => {
  let taken = false;

  flushSync(() => {
    taken = take();
  });

  if (taken) {
    event.preventDefault();
    event.stopPropagation();
  }

  return taken;
};
