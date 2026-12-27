const queues = new Map<string, Promise<unknown>>();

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

export const createSerial = () => {
  let running: Promise<unknown> = Promise.resolve();

  return <T>(work: () => Promise<T>) => {
    const next = running.then(work);

    running = next.catch(() => undefined);

    return next;
  };
};
