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
