export const createTrustedClaim = (
  claim: () => Promise<{ claim: string }>,
  assertRunning: () => void,
) => {
  let consumed = false;

  return async () => {
    assertRunning();

    if (consumed) throw new Error('Desktop claim already consumed.');

    consumed = true;

    const result = await claim();

    assertRunning();

    return result;
  };
};
