/**
 * Moves this realm's clock `offset` ms from the real one, still ticking with it: `Date.now()`,
 * `new Date()` and `Date()` read the moved time, and a date made from a given time is that time.
 * It refers to nothing outside itself, so a page can run it as an init script too.
 */
export const moveClock = (offset: number) => {
  const RealDate = globalThis.Date;
  const now = () => RealDate.now() + offset;

  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, key, receiver) => (key === 'now' ? now : Reflect.get(target, key, receiver)),
  });
};
