const queues = new Map<string, Promise<unknown>>();

// Work under one key runs one at a time, so a read-modify-write can't drop a change made meanwhile.
export const serialize = <T>(key: string, work: () => Promise<T>) => {
  const run = (queues.get(key) ?? Promise.resolve()).then(work, work);

  const tail = run.catch(() => {
    // The returned run carries the failure; the queue tail must remain usable.
  });

  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });

  return run;
};

/** One queue of its own: its work runs one at a time, in the order asked, whether the last failed or not. */
export const createSerial = () => {
  let running: Promise<unknown> = Promise.resolve();

  return <T>(work: () => Promise<T>) => {
    const next = running.then(work);

    running = next.catch(() => undefined);

    return next;
  };
};
