import {
  CONTROL_COMMAND_MS,
  CONTROL_LEASE_MS,
  CONTROL_POLL_MS,
  ExtensionControlActionSchema,
  ExtensionControlRefusedError,
  ExtensionControlResultSchema,
  MAX_CONTROL_GRANTS,
} from '@visor/shared/browser/browser-extension-control';
import type {
  ExtensionControlAction,
  ExtensionControlOutput,
  ExtensionControlTab,
} from '@visor/shared/browser/browser-extension-control';
import { RequestError } from '@visor/shared/responses';

type Pending = {
  id: string;
  action: ExtensionControlAction;
  dispatched: boolean;
  expiresAt: number;
  finish: (output: ExtensionControlOutput) => void;
};

type Grant = {
  id: string;
  pairingId: string;
  origin: string;
  key: string;
  expiresAt: number;
  page?: ExtensionControlTab['page'];
  authorized: () => Promise<boolean>;
  pending?: Pending;
  answerHeld?: (asking: boolean) => void;
};

const hold = (grant: Grant, signal: AbortSignal) =>
  new Promise<boolean>((resolve) => {
    const answer = (asking: boolean) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', left);
      grant.answerHeld = undefined;
      resolve(asking);
    };

    const left = () => answer(false);
    const timeout = setTimeout(() => answer(true), CONTROL_POLL_MS);

    grant.answerHeld?.(false);
    grant.answerHeld = answer;
    signal.addEventListener('abort', left, { once: true });

    if (signal.aborted) left();
  });

const unavailable = () =>
  new ExtensionControlRefusedError(
    'Connected tab access is unavailable. Explicitly enable Allow agent control for this conversation and tab.',
  );

const failure = (pending?: Pick<Pending, 'dispatched'>): ExtensionControlOutput => ({
  type: 'error',
  code: pending?.dispatched ? 'uncertain' : 'refused',
});

const unanswered = (error: unknown) =>
  error instanceof RequestError && error.code === 'unavailable' && ('unanswered' as const);

export const createExtensionControl = ({
  onChange,
}: { onChange?: (origin: string, key: string) => void } = {}) => {
  const grants = new Map<string, Grant>();
  let closed = false;

  const remove = (grant: Grant) => {
    if (grants.delete(grant.id)) onChange?.(grant.origin, grant.key);

    grant.pending?.finish(failure(grant.pending));
    grant.answerHeld?.(true);
  };

  const live = (grant: Grant) =>
    !closed && grants.get(grant.id) === grant && grant.expiresAt > Date.now();

  const check = async (grant: Grant): Promise<'allowed' | 'denied' | 'unanswered'> => {
    const answer = live(grant) && (await grant.authorized().catch(unanswered));

    if (!answer || !live(grant)) {
      remove(grant);

      return 'denied';
    }

    return answer === true ? 'allowed' : answer;
  };

  const valid = async (grant: Grant) => (await check(grant)) === 'allowed';

  const renewed = async (grant: Grant) => {
    const answer = await check(grant);

    if (answer === 'denied') throw unavailable();

    if (answer === 'allowed') grant.expiresAt = Date.now() + CONTROL_LEASE_MS;

    return answer === 'allowed';
  };

  let timer: ReturnType<typeof setInterval> | undefined;

  const sweep = () => {
    for (const grant of grants.values()) {
      if (!live(grant)) remove(grant);
    }

    if (!grants.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  const owned = (id: string, pairingId: string) => {
    const grant = grants.get(id);

    if (!grant || grant.pairingId !== pairingId) throw unavailable();

    return grant;
  };

  return {
    grant: async (input: {
      pairingId: string;
      origin: string;
      key: string;
      page?: ExtensionControlTab['page'];
      authorized: () => Promise<boolean>;
    }) => {
      sweep();

      if (closed || grants.size >= MAX_CONTROL_GRANTS || !(await input.authorized())) {
        throw unavailable();
      }

      if (closed || grants.size >= MAX_CONTROL_GRANTS) throw unavailable();

      const grant: Grant = {
        ...input,
        id: crypto.randomUUID(),
        expiresAt: Date.now() + CONTROL_LEASE_MS,
      };

      grants.set(grant.id, grant);
      onChange?.(grant.origin, grant.key);

      if (!timer) {
        timer = setInterval(sweep, 1000);
        timer.unref();
      }

      return { grantId: grant.id, expiresAt: grant.expiresAt };
    },
    list: async (origin: string, key: string) => {
      const matching = [...grants.values()].filter(
        (grant) => grant.origin === origin && grant.key === key,
      );

      const active = await Promise.all(
        matching.map(async (grant): Promise<ExtensionControlTab | undefined> =>
          (await valid(grant))
            ? { grantId: grant.id, ...(grant.page ? { page: grant.page } : {}) }
            : undefined,
        ),
      );

      return { grants: active.filter((tab): tab is ExtensionControlTab => tab !== undefined) };
    },
    poll: async (
      pairingId: string,
      id: string,
      { renew = false, held }: { renew?: boolean; held?: AbortSignal } = {},
    ) => {
      const grant = owned(id, pairingId);

      if (!(await renewed(grant))) return { expiresAt: grant.expiresAt, command: null };

      if (!renew && held && !grant.pending) {
        const asking = await hold(grant, held);

        if (!asking || !(await renewed(grant))) {
          return { expiresAt: grant.expiresAt, command: null };
        }
      }

      const pending = grant.pending;

      if (renew || !pending || pending.dispatched) {
        return { expiresAt: grant.expiresAt, command: null };
      }

      if (pending.expiresAt <= Date.now()) {
        pending.finish(failure(pending));

        return { expiresAt: grant.expiresAt, command: null };
      }

      pending.dispatched = true;

      return {
        expiresAt: grant.expiresAt,
        command: {
          id: pending.id,
          grantId: id,
          expiresAt: pending.expiresAt,
          action: pending.action,
        },
      };
    },
    result: async (pairingId: string, input: unknown) => {
      const result = ExtensionControlResultSchema.parse(input);
      const grant = owned(result.grantId, pairingId);
      const pending = grant.pending;

      if (
        !pending ||
        !pending.dispatched ||
        pending.id !== result.id ||
        (await check(grant)) === 'denied' ||
        grant.pending !== pending ||
        pending.expiresAt <= Date.now()
      ) {
        throw unavailable();
      }

      const output = result.output;

      if (
        output.type !== 'error' &&
        (pending.action.type === 'screenshot' ? output.type !== 'image' : output.type !== 'text')
      ) {
        throw unavailable();
      }

      pending.finish(output);

      return { acknowledged: true as const };
    },
    revoke: (pairingId: string, id: string) => {
      const grant = owned(id, pairingId);

      remove(grant);

      return { revoked: true as const };
    },
    revokePairing: (pairingId: string) => {
      for (const grant of grants.values()) if (grant.pairingId === pairingId) remove(grant);
    },
    execute: async (
      origin: string,
      key: string,
      id: string,
      rawAction: ExtensionControlAction,
      signal?: AbortSignal,
    ): Promise<ExtensionControlOutput> => {
      const action = ExtensionControlActionSchema.parse(rawAction);

      signal?.throwIfAborted();

      const grant = grants.get(id);

      if (!grant || grant.origin !== origin || grant.key !== key || !(await valid(grant))) {
        throw unavailable();
      }

      signal?.throwIfAborted();

      if (grant.pending) throw unavailable();

      const { output, dispatched } = await new Promise<{
        output: ExtensionControlOutput;
        dispatched: boolean;
      }>((resolve) => {
        const pending: Pending = {
          id: crypto.randomUUID(),
          action,
          dispatched: false,
          expiresAt: Date.now() + CONTROL_COMMAND_MS,
          finish: (result) => {
            if (grant.pending !== pending) return;

            grant.pending = undefined;
            clearTimeout(timeout);
            signal?.removeEventListener('abort', aborted);
            resolve({ output: result, dispatched: pending.dispatched });
          },
        };

        const aborted = () => pending.finish(failure(pending));
        const timeout = setTimeout(aborted, CONTROL_COMMAND_MS);

        grant.pending = pending;
        signal?.addEventListener('abort', aborted, { once: true });

        if (signal?.aborted) aborted();

        grant.answerHeld?.(true);
      });

      if (!(await valid(grant))) return failure({ dispatched });

      return output;
    },
    close: () => {
      closed = true;
      clearInterval(timer);

      for (const grant of grants.values()) remove(grant);
    },
  };
};
