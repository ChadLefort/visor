/**
 * Asks until `check` gives something truthy, and returns it, or throws once `timeout` passes. Tests
 * wait on background work this way, by a deadline rather than a count of tries, since the full
 * parallel run can stretch what takes a moment alone well past a fixed number of short naps.
 */
export const eventually = async <T>(
  check: () => T | Promise<T>,
  { timeout = 20_000, interval = 25, message = 'Timed out waiting.' } = {},
): Promise<NonNullable<T>> => {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const value = await check();

    if (value) return value;

    await Bun.sleep(interval);
  }

  throw new Error(message);
};
