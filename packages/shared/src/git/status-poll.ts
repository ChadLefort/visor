export const GIT_FRESH_MS = 5000;

const POLL_MS = 4000;

const FAILING_POLL_MS = 30_000;

type Polled = { fetchFailureCount: number; data?: unknown };

export const statusPoll = ({ fetchFailureCount, data }: Polled) => {
  if (!fetchFailureCount) return POLL_MS;

  return data ? FAILING_POLL_MS : false;
};
