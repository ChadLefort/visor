import { EXTENSION_CLIENT_OPERATIONS } from '@visor/shared/browser-extension-client';
import {
  type ExtensionControlAction,
  ExtensionControlGrantIdSchema,
  ExtensionControlGrantSchema,
  type ExtensionControlOutput,
  ExtensionControlPollRequestSchema,
  ExtensionControlRefusedError,
  ExtensionControlResultSchema,
} from '@visor/shared/browser-extension-control';

// A test may load another app as it ships: the extension's fakes answer with the app's own broker.
import { createExtensionControl } from '../../../app/src/server/browser-extension/control';

type Endpoint = 'control-grant' | 'control-poll' | 'control-result' | 'control-revoke';

const ENDPOINTS = ['control-grant', 'control-poll', 'control-result', 'control-revoke'] as const;

/** The control endpoint `path` names, or undefined for any other. */
export const controlEndpoint = (path: string): Endpoint | undefined =>
  ENDPOINTS.find((endpoint) => path === EXTENSION_CLIENT_OPERATIONS[endpoint].path);

// `at` is when it arrived, by the broker's clock.
type Poll = { grantId: string; renew: boolean; command: string | null; at: number };

type Result = ReturnType<typeof ExtensionControlResultSchema.parse> & { acknowledged: boolean };

/**
 * Resolves on the event loop's next turn, by when every microtask queued before it has run, and
 * every in-memory body read has finished. The broker, the fake Chrome and the extension's worker
 * between its timers wait on nothing else, so whatever they had started has settled by then.
 */
export const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

const refused = () => Response.json({ code: 'controlRefused' }, { status: 503 });

/**
 * The backend's control routes for one pairing, answered by the app's own broker, so a fake backend
 * hands out, expires and accepts commands exactly as Visor does. The agent's side is `queue`, which
 * sends a command as the agent's tool does and returns what the agent gets back.
 *
 * `faults` make it misbehave as a broken backend or network would, for the extension's own checks.
 * `now` is the broker's clock.
 */
export const controlBroker = ({ now = Date.now }: { now?: () => number } = {}) => {
  const broker = createExtensionControl({ now });
  const pairingId = crypto.randomUUID();

  const faults = {
    beforeGrant: async () => {},
    beforePoll: async (_renew: boolean) => {},
    /** Runs once the broker has answered a poll, as a slow response does before it arrives. */
    afterPoll: async () => {},
    beforeResult: async () => {},
    failGrant: false,
    /** Hands the last command out again on a poll with nothing new, as a broker replaying it would. */
    duplicate: false,
    /** Hands each command out under another grant's ID. */
    foreignGrant: false,
  };

  let current: { grantId: string; origin: string; key: string } | undefined;
  let latest: string | undefined;
  let last: Awaited<ReturnType<typeof broker.poll>>['command'] = null;
  // Commands the agent sent before control was on, which go to the next grant.
  const early: (() => void)[] = [];
  const polls: Poll[] = [];
  const results: Result[] = [];
  const counts = new Map<Endpoint, number>();
  const waiters: { endpoint: Endpoint; count: number; resolve: () => void }[] = [];

  const arrive = (endpoint: Endpoint) => {
    const count = (counts.get(endpoint) ?? 0) + 1;

    counts.set(endpoint, count);

    for (const waiter of waiters.filter((entry) => entry.endpoint === endpoint))
      if (waiter.count <= count) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve();
      }
  };

  /** Resolves once `endpoint` has answered its `count`th request since the broker started. */
  const arrived = (endpoint: Endpoint, count = 1) =>
    new Promise<void>((resolve) => {
      if ((counts.get(endpoint) ?? 0) >= count) resolve();
      else waiters.push({ endpoint, count, resolve });
    });

  const send = (grant: NonNullable<typeof current>, action: ExtensionControlAction) => {
    const outcome = broker.execute(grant.origin, grant.key, grant.grantId, action);

    // Handled, so a refusal a test never reads doesn't fail it, while one that awaits it still sees it.
    outcome.catch(() => {});

    return outcome;
  };

  /**
   * Sends `action` to the extension as the agent does, and resolves once it's pending, with what
   * the agent gets back. Before control is on, it goes as soon as it's granted.
   */
  const queue = async (action: ExtensionControlAction) => {
    const grant = current;

    if (!grant) {
      const outcome = new Promise<ExtensionControlOutput>((resolve, reject) => {
        early.push(() => {
          if (current) send(current, action).then(resolve, reject);
        });
      });

      outcome.catch(() => {});

      return { outcome };
    }

    const outcome = send(grant, action);

    await nextTurn();

    return { outcome };
  };

  const grant = async (body: unknown) => {
    const input = ExtensionControlGrantSchema.parse(body);

    await faults.beforeGrant();

    if (faults.failGrant) return new Response(null, { status: 503 });

    const granted = await broker.grant({
      pairingId,
      origin: input.origin,
      key: input.key,
      page: input.page,
      authorized: async () => true,
    });

    current = { grantId: granted.grantId, origin: input.origin, key: input.key };
    latest = granted.grantId;

    if (early.length) {
      for (const start of early.splice(0)) start();

      await nextTurn();
    }

    return Response.json(granted);
  };

  const poll = async (body: unknown) => {
    const { grantId, renew = false } = ExtensionControlPollRequestSchema.parse(body);
    const at = now();

    await faults.beforePoll(renew);

    const answer = await broker.poll(pairingId, grantId, { renew });
    let command = answer.command;

    if (!command && !renew && faults.duplicate && last?.grantId === grantId) command = last;

    if (command) last = command;

    if (command && faults.foreignGrant) command = { ...command, grantId: crypto.randomUUID() };

    polls.push({ grantId, renew, command: command?.id ?? null, at });
    await faults.afterPoll();

    return Response.json({ expiresAt: answer.expiresAt, command });
  };

  const result = async (body: unknown) => {
    await faults.beforeResult();

    const reported = ExtensionControlResultSchema.parse(body);

    const acknowledged = await broker.result(pairingId, reported).then(
      () => true,
      (error: unknown) => {
        if (error instanceof ExtensionControlRefusedError) return false;

        throw error;
      },
    );

    results.push({ ...reported, acknowledged });

    return acknowledged ? Response.json({ acknowledged: true }) : refused();
  };

  const revoke = (body: unknown) => {
    const { grantId } = ExtensionControlGrantIdSchema.parse(body);

    if (current?.grantId === grantId) current = undefined;

    return Response.json(broker.revoke(pairingId, grantId));
  };

  const answer = (endpoint: Endpoint, body: unknown) => {
    if (endpoint === 'control-grant') return grant(body);

    if (endpoint === 'control-poll') return poll(body);

    if (endpoint === 'control-result') return result(body);

    return revoke(body);
  };

  /** Answers a request to one of the control endpoints, with the body it carried. */
  const handle = async (endpoint: Endpoint, body: unknown) => {
    try {
      return await answer(endpoint, body);
    } catch (error) {
      if (error instanceof ExtensionControlRefusedError) return refused();

      throw error;
    } finally {
      arrive(endpoint);
    }
  };

  return {
    handle,
    queue,
    arrived,
    faults,
    polls,
    results,
    /** The last grant the broker made, which the agent's commands go to while it's on. */
    get grantId() {
      return latest;
    },
    close: () => broker.close(),
  };
};
