/**
 * A Monday morning, UTC. The demo's server runs from it (`--clock`) and seeds its calendar, todos and
 * reminders around it, and every page's clock is frozen there, so what's due and what's next read the
 * same on server and page on every run.
 */
export const DEMO_NOW = '2036-03-03T09:30:00Z';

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
