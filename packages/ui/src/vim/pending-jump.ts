// A Space w key for an area that wasn't showing, which lands there once the area shows.
let pendingJump: string | undefined;

/** Lands on the area this jump goes to once it shows, for a key that first had to open it. */
export const jumpOnceShown = (jump: string) => {
  pendingJump = jump;
};

/** Whether this jump was waiting for its area to show, which it now has. */
export const takePendingJump = (jump: string) => {
  const waiting = pendingJump === jump;

  if (waiting) pendingJump = undefined;

  return waiting;
};
