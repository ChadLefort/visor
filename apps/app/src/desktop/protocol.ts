export type DesktopRPC = {
  bun: {
    requests: {
      claimSession: { params: undefined; response: { claim: string } };
    };
    messages: Record<never, never>;
  };
  webview: { requests: Record<never, never>; messages: Record<never, never> };
};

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
