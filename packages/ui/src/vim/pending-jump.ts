let pendingJump: string | undefined;
let cancel: AbortController | undefined;

export const jumpOnceShown = (jump: string) => {
  cancel?.abort();
  cancel = new AbortController();
  pendingJump = jump;

  addEventListener('keydown', () => pendingJump === jump && (pendingJump = undefined), {
    capture: true,
    once: true,
    signal: cancel.signal,
  });
};

export const takePendingJump = (jump: string) => {
  const waiting = pendingJump === jump;

  if (waiting) {
    pendingJump = undefined;
    cancel?.abort();
  }

  return waiting;
};
