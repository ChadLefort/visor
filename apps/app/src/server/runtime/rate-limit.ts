/** Lets at most `perMinute` calls through in any minute; a refused call doesn't count. */
export const createRateLimit = (perMinute: number, now: () => number = Date.now) => {
  let accepted: number[] = [];

  return () => {
    const time = now();

    accepted = accepted.filter((at) => at > time - 60_000);

    if (accepted.length >= perMinute) return false;

    accepted.push(time);

    return true;
  };
};
