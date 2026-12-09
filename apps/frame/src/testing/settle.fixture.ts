// oxlint-disable-next-line visor/comments -- fake timers do not flush promise microtasks
/** Runs the promise chains a test started, which fake timers leave alone. */
export const settle = async () => {
  for (let step = 0; step < 50; step++) await Promise.resolve();
};
