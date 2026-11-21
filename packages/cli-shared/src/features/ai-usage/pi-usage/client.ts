import type { EventBus } from '@earendil-works/pi-coding-agent';

/** pi-usage's channels: one provider's report, or what it could report, read without a request. */
export type UsageChannel = 'usage:query:v1' | 'usage:capabilities:v1';

/** The session a request belongs to, which pi-usage answers only for its own. */
export type UsageScope = { session: unknown; sessionId: string };

export type UsageRequest = UsageScope & { providerId: string; refresh?: boolean };

/** How long pi-usage has to settle a request it took, as its protocol allows. */
const DEADLINE_MS = 15_000;

const unavailable = (reason: 'cancelled' | 'timeout' | 'no-service' | 'protocol-error') => ({
  status: 'unavailable',
  reason,
});

/**
 * Sends one request over pi.events and waits for the answer pi-usage offers, bounded by `signal`
 * and the protocol's deadline. pi-usage has to offer it while the request is being sent; without
 * an offer no service is listening. The answer comes back unchecked.
 */
export const requestUsage = (
  bus: Pick<EventBus, 'emit'>,
  channel: UsageChannel,
  request: UsageRequest,
  signal: AbortSignal,
  deadlineMs = DEADLINE_MS,
): Promise<unknown> => {
  if (signal.aborted) return Promise.resolve(unavailable('cancelled'));

  return new Promise((resolve) => {
    // Ends the service's own work once this request has its answer, whichever way it ends.
    const controller = new AbortController();
    let open = true;
    let offered = false;
    let done = false;

    const finish = (result: unknown) => {
      if (done) return;

      done = true;
      open = false;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      resolve(result);
      controller.abort();
    };

    const cancel = () => finish(unavailable('cancelled'));
    const timer = setTimeout(() => finish(unavailable('timeout')), deadlineMs);

    signal.addEventListener('abort', cancel, { once: true });

    const respond = (result: unknown) => {
      const accepted = open && !offered && !done;

      if (accepted) offered = true;

      // A late or second offer is turned down, but its rejection is still caught.
      void Promise.resolve(result).then(
        (value) => accepted && finish(value),
        () => accepted && finish(unavailable('protocol-error')),
      );

      return accepted;
    };

    try {
      bus.emit(channel, { ...request, signal: controller.signal, respond });
    } catch {
      // A listener that throws answers nothing.
      finish(unavailable('protocol-error'));
    } finally {
      open = false;
    }

    if (!offered) finish(unavailable('no-service'));
  });
};
