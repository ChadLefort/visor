/** Refers to nothing outside itself, so a page can run it as an init script. */
export const moveClock = (offset: number) => {
  const RealDate = globalThis.Date;
  const now = () => RealDate.now() + offset;

  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => {
      const date: unknown = Reflect.construct(target, args.length ? args : [now()], newTarget);

      if (!(date instanceof RealDate)) throw new TypeError('Date built no date.');

      return date;
    },
    apply: () => new RealDate(now()).toString(),
    get: (target, key, receiver): unknown =>
      key === 'now' ? now : (Reflect.get(target, key, receiver) as unknown),
  });
};

export const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
