import type { KeyEvent } from '@opentui/core';
import { flushSync } from '@opentui/react';

// oxlint-disable-next-line visor/comments -- a terminal sends fast keys in one read, so this draws what a key did before the next is heard, and ends one that was taken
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
