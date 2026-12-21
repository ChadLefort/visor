// oxlint-disable-next-line visor/comments -- a revocation from another process reaches no hook here
/**
 * How long a request's passed session check answers its later ones, like a stream's before each
 * update or a route's again after reading a body. Every new request checks afresh, and any request
 * that may write, a sign-out or a revocation among them, ends the reuse as it starts and as it
 * ends, so this only spares one request repeating the same question. A session revoked by another
 * process, like the recovery CLI, is seen within this long.
 */
const RECHECK_MS = 1000;

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const createSessionRechecks = (now = () => Date.now()) => {
  const passed = new WeakMap<Request, { at: number; writes: number }>();
  let writes = 0;

  return {
    admitted: (request: Request) => {
      if (READS.has(request.method)) return () => {};

      writes++;

      return () => {
        writes++;
      };
    },
    passed: (request: Request) => {
      passed.set(request, { at: now(), writes });
    },
    check: async (request: Request, ask: () => Promise<boolean>) => {
      const last = passed.get(request);

      if (last && last.writes === writes && now() - last.at < RECHECK_MS) return true;

      const before = { at: now(), writes };
      const signedIn = await ask();

      if (signedIn) passed.set(request, before);
      else passed.delete(request);

      return signedIn;
    },
  };
};

export type SessionRechecks = ReturnType<typeof createSessionRechecks>;
