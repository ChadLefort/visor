// A test may load another app as it ships: the extension's fakes answer with the app's own broker.
import { createExtensionControl } from '@visor/app/src/server/browser-extension/control';
import { EXTENSION_CLIENT_OPERATIONS } from '@visor/shared/browser/browser-extension-client';
import {
  ExtensionControlGrantIdSchema,
  ExtensionControlGrantSchema,
  ExtensionControlPollRequestSchema,
  ExtensionControlRefusedError,
  ExtensionControlResultSchema,
} from '@visor/shared/browser/browser-extension-control';
import type {
  ExtensionControlAction,
  ExtensionControlOutput,
} from '@visor/shared/browser/browser-extension-control';

type Endpoint = 'control-grant' | 'control-poll' | 'control-result' | 'control-revoke';

const ENDPOINTS = ['control-grant', 'control-poll', 'control-result', 'control-revoke'] as const;

export const controlEndpoint = (path: string): Endpoint | undefined =>
  ENDPOINTS.find((endpoint) => path === EXTENSION_CLIENT_OPERATIONS[endpoint].path);

type Poll = { grantId: string; renew: boolean; command: string | null; at: number };

type Result = ReturnType<typeof ExtensionControlResultSchema.parse> & { acknowledged: boolean };

/**
 * Resolves on the event loop's next turn, by when every microtask queued before it has run, and
 * every in-memory body read has finished. The broker, the fake Chrome and the extension's worker
 * between its timers wait on nothing else, so whatever they had started has settled by then.
 */
export const nextTurn = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const refused = () => Response.json({ code: 'controlRefused' }, { status: 503 });

export const controlBroker = () => {
  const broker = createExtensionControl();
  const pairingId = crypto.randomUUID();

  const faults = {
    beforeGrant: async () => {},
    beforePoll: async (_renew: boolean) => {},
    afterPoll: async () => {},
    beforeResult: async () => {},
    failGrant: false,
    duplicate: false,
    answersAtOnce: false,
    foreignGrant: false,
  };

  let current: { grantId: string; origin: string; key: string } | undefined;
  let latest: typeof current;
  let last: Awaited<ReturnType<typeof broker.poll>>['command'] = null;
  const early: (() => void)[] = [];
  const polls: Poll[] = [];
  const results: Result[] = [];
  const counts = new Map<Endpoint, number>();
  const waiters: { endpoint: Endpoint; count: number; resolve: () => void }[] = [];

  const arrive = (endpoint: Endpoint) => {
    const count = (counts.get(endpoint) ?? 0) + 1;

    counts.set(endpoint, count);

    for (const waiter of waiters.filter((entry) => entry.endpoint === endpoint)) {
      if (waiter.count <= count) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve();
      }
    }
  };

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

  /** Aims at the last grant given, also once it was revoked, where `queue` waits for the next one. */
  const queueForLast = async (action: ExtensionControlAction) => {
    if (!latest) throw new Error('No grant was given yet.');

    void send(latest, action);
    await nextTurn();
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
    latest = current;

    if (early.length) {
      for (const start of early.splice(0)) start();

      await nextTurn();
    }

    return Response.json(granted);
  };

  const poll = async (body: unknown, signal: AbortSignal) => {
    const { grantId, renew = false } = ExtensionControlPollRequestSchema.parse(body);
    const at = Date.now();

    await faults.beforePoll(renew);

    const answer = await broker.poll(pairingId, grantId, {
      renew,
      ...(faults.answersAtOnce ? {} : { held: signal }),
    });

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

  const answer = (endpoint: Endpoint, body: unknown, signal: AbortSignal) => {
    if (endpoint === 'control-grant') return grant(body);

    if (endpoint === 'control-poll') return poll(body, signal);

    if (endpoint === 'control-result') return result(body);

    return revoke(body);
  };

  const handle = async (endpoint: Endpoint, body: unknown, signal: AbortSignal) => {
    try {
      return await answer(endpoint, body, signal);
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
    queueForLast,
    arrived,
    faults,
    polls,
    results,
    get grantId() {
      return latest?.grantId;
    },
    close: () => broker.close(),
  };
};
