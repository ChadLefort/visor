import { BoundedBodyError, readBoundedJson } from '@visor/shared/bounded-body';
import {
  decodeExtensionCode,
  EXTENSION_CLIENT_STATUS,
  EXTENSION_DELIVERY_ERRORS,
  EXTENSION_REQUEST_MS,
  EXTENSION_RESPONSE_BYTES,
  EXTENSION_SETTINGS,
  ExtensionCapabilitySchema,
} from '@visor/shared/browser/browser-extension';
import type { ExtensionPickSchema } from '@visor/shared/browser/browser-extension';
import { EXTENSION_CLIENT_OPERATIONS } from '@visor/shared/browser/browser-extension-client';
import type {
  ExtensionClientOperation,
  ExtensionClientRequest,
  ExtensionClientResponse,
} from '@visor/shared/browser/browser-extension-client';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { logFailure } from '../log';
import { permissionPattern } from '../origins';
import { PairingSchema } from '../protocol';
import type { Binding } from '../protocol';
import type { Authority } from './authority';
import { createStorageWriter } from './storage';

const STORAGE_KEY = 'visor-backend-pairing';

const StoredPairingSchema = z.strictObject({
  ...PairingSchema.shape,
  token: ExtensionCapabilitySchema.shape.token,
});

type StoredPairing = z.infer<typeof StoredPairingSchema>;

const RESPONSES: {
  [O in ExtensionClientOperation]: { response: z.ZodMiniType<ExtensionClientResponse<O>> };
} = EXTENSION_CLIENT_OPERATIONS;

class BackendError extends Error {}

const readJson = (response: Response, limit: number) =>
  readBoundedJson(response.body, { limit }).catch((error: unknown) => {
    throw error instanceof BoundedBodyError && error.reason === 'too-large'
      ? new BackendError('Visor returned an oversized response.')
      : error;
  });

const readErrorMessage = async (
  response: Response,
  contract: (typeof EXTENSION_CLIENT_OPERATIONS)[ExtensionClientOperation],
  token: string | undefined,
) => {
  const fallback = contract.errors[response.status] ?? contract.failure;

  if (
    !contract.deliveryErrors ||
    !token ||
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    await response.body?.cancel().catch(() => {});

    return fallback;
  }

  const body = JsonObjectSchema.safeParse(await readJson(response, 4096).catch(() => null));

  const parsed = contract.deliveryErrors.safeParse(
    body.success && Object.keys(body.data).length === 1
      ? { ...body.data, status: response.status }
      : null,
  );

  return parsed.success ? EXTENSION_DELIVERY_ERRORS[parsed.data.code] : fallback;
};

const toRequestError = (error: unknown, timedOut: boolean, aborted: boolean) => {
  if (error instanceof BackendError) return error;

  if (timedOut) {
    return new Error(
      `Visor did not respond within ${EXTENSION_REQUEST_MS / 1000} seconds. Check the desktop draft before trying again.`,
      { cause: error },
    );
  }

  if (aborted) {
    return new Error('The connection changed. Check the desktop draft before trying again.', {
      cause: error,
    });
  }

  return new Error(
    'Cannot reach Visor. Check that the paired backend is running and host access is allowed.',
    { cause: error },
  );
};

export const createBackend = (
  api: Pick<typeof chrome, 'storage' | 'permissions'>,
  authority: Authority,
  fetcher: typeof fetch = fetch,
) => {
  let pairing: StoredPairing | null = null;
  const persist = createStorageWriter();
  const startup = authority.pairing();
  const pending = new Set<AbortController>();
  const captures = new Map<number, AbortController>();

  authority.onRevoke((revocation) => {
    if (revocation.scope === 'tab') captures.get(revocation.tabId)?.abort();
  });

  const ready = (async () => {
    await api.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

    const stored = await api.storage.local.get(STORAGE_KEY);
    const parsed = StoredPairingSchema.safeParse(stored[STORAGE_KEY]);

    if (parsed.success && startup.current()) pairing = parsed.data;
    else if (stored[STORAGE_KEY] !== undefined) {
      await persist(() => api.storage.local.remove(STORAGE_KEY));
    }

    return parsed.success ? parsed.data : null;
  })();

  const pairingAuthority = (id: string) => {
    const lease = authority.pairing();

    return () => {
      if (!pairing || pairing.id !== id || !lease.current()) {
        throw new Error('The pairing changed. Connect this tab again.');
      }
    };
  };

  const clear = async () => {
    const reset = authority.revokePairing();

    pairing = null;

    for (const controller of pending) controller.abort();

    await ready;
    await persist(() => api.storage.local.remove(STORAGE_KEY));
    await reset;
  };

  const allowed = (origin: string) =>
    api.permissions.contains({ origins: [permissionPattern(origin)] });

  const assertPairing = async (id: string) => {
    await ready;

    const assertCurrent = pairingAuthority(id);
    const active = pairing;

    assertCurrent();

    if (!active) throw new Error('Connect the extension to Visor first.');

    if (!(await allowed(active.origin))) {
      assertCurrent();
      await clear();
      throw new Error('Visor host access was removed. Connect the extension again.');
    }

    assertCurrent();

    return active;
  };

  const current = async () => {
    await ready;

    if (!pairing) return null;

    return PairingSchema.parse({ id: pairing.id, origin: pairing.origin, name: pairing.name });
  };

  const request = async <O extends ExtensionClientOperation>(
    origin: string,
    operation: O,
    body: ExtensionClientRequest<O>,
    token?: string,
    controller = new AbortController(),
  ): Promise<ExtensionClientResponse<O>> => {
    const contract = EXTENSION_CLIENT_OPERATIONS[operation];
    const input = contract.request.parse(body);
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, EXTENSION_REQUEST_MS);

    try {
      const response = await fetcher(new URL(contract.path, origin), {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });

      if (!response.ok) {
        const message = await readErrorMessage(response, contract, token);

        if (
          (response.status === EXTENSION_CLIENT_STATUS.unpaired ||
            response.status === EXTENSION_CLIENT_STATUS.forbidden) &&
          pairing?.token === token
        ) {
          await clear();
        }

        throw new BackendError(message);
      }

      const parsed = RESPONSES[operation].response.safeParse(
        await readJson(response, EXTENSION_RESPONSE_BYTES),
      );

      if (!parsed.success) throw new BackendError('Visor returned an invalid response.');

      return parsed.data;
    } catch (error) {
      throw toRequestError(error, timedOut, controller.signal.aborted);
    } finally {
      clearTimeout(timer);
    }
  };

  const forget = async () => {
    const previous = pairing;
    const restoring = startup.current() && !pairing;
    const cleared = clear();
    const initial = await ready;
    const active = previous ?? (restoring ? initial : null);

    await cleared;

    if (!active) return;

    try {
      if (!(await allowed(active.origin))) throw new Error('Host access removed');

      await request(active.origin, 'disconnect', {}, active.token);
    } catch {
      throw new Error(
        `Disconnected here, but Visor couldn’t revoke access. Revoke it in ${EXTENSION_SETTINGS}.`,
      );
    }
  };

  const pair = async (code: string) => {
    const decoded = (() => {
      try {
        return decodeExtensionCode(code);
      } catch {
        throw new Error(`Paste a valid connection code from ${EXTENSION_SETTINGS}.`);
      }
    })();

    const cleared = clear();
    const lease = authority.pairing();

    await cleared;

    if (!(await allowed(decoded.origin))) {
      throw new Error('Allow access to the backend host before connecting.');
    }

    if (!lease.current()) throw new Error('The pairing changed. Try connecting again.');

    const result = await request(decoded.origin, 'redeem', { code });

    if (result.origin !== decoded.origin) {
      throw new Error(
        'Visor returned an invalid pairing response. Generate a new connection code.',
      );
    }

    if (!lease.current()) {
      await request(decoded.origin, 'disconnect', {}, result.token).catch(
        logFailure('could not revoke a late pairing'),
      );
      throw new Error('The pairing changed. Try connecting again.');
    }

    pairing = StoredPairingSchema.parse({ ...result, name: decoded.origin });

    const active = pairing;

    try {
      await persist(async () => {
        if (lease.current() && pairing === active) {
          await api.storage.local.set({ [STORAGE_KEY]: active });
        }
      });

      const available = await instances();
      const local = available.find((instance) => instance.url === active.origin);

      if (!local) throw new Error('Visor returned no paired backend instance.');

      if (!lease.current() || pairing !== active) throw new Error('The pairing changed.');

      pairing = { ...active, name: local.name };

      const named = pairing;

      await persist(async () => {
        if (lease.current() && pairing === named) {
          await api.storage.local.set({ [STORAGE_KEY]: named });
        }
      });

      if (!lease.current() || pairing !== named) throw new Error('The pairing changed.');

      return { id: named.id, origin: named.origin, name: named.name };
    } catch (error) {
      if (lease.current()) await clear().catch(logFailure('could not clear an unfinished pairing'));

      await request(active.origin, 'disconnect', {}, active.token).catch(
        logFailure('could not revoke an unfinished pairing'),
      );

      throw new Error(
        `Pairing could not finish. Check Visor and extension storage, then generate a new connection code in ${EXTENSION_SETTINGS}.`,
        { cause: error },
      );
    }
  };

  const authenticated = async <O extends ExtensionClientOperation>(
    operation: O,
    body: ExtensionClientRequest<O>,
    {
      pairingId,
      assertAuthority,
      controller = new AbortController(),
    }: { pairingId?: string; assertAuthority?: () => void; controller?: AbortController } = {},
  ) => {
    await ready;

    const active = await assertPairing(pairingId ?? pairing?.id ?? '');
    const assertCurrent = pairingAuthority(active.id);

    assertCurrent();
    assertAuthority?.();
    pending.add(controller);

    try {
      const response = await request(active.origin, operation, body, active.token, controller);

      assertCurrent();
      assertAuthority?.();

      return response;
    } finally {
      pending.delete(controller);
    }
  };

  const instances = async () => (await authenticated('instances', {})).instances;

  const conversations = (origin: string, id?: string) =>
    authenticated('conversations', { origin }, { pairingId: id });

  const discover = async (origin: string, id?: string) => {
    const result = await conversations(origin, id);

    return {
      conversations: result.conversations.map((conversation) => ({ ...conversation, origin })),
      receivers: result.receivers,
    };
  };

  const destination = async (origin: string, key: string, id: string, receiverId: string) => {
    const result = await conversations(origin, id);
    const conversation = result.conversations.find((item) => item.key === key);

    const receiver = result.receivers.find((item) => item.id === receiverId);

    if (!conversation) {
      throw new Error('The conversation is unavailable. Choose it again in Visor.');
    }

    if (!receiver) throw new Error('Choose an open Visor desktop window for this instance.');

    return { ...conversation, receiverId: receiver.id };
  };

  const capture = async (
    binding: Binding,
    pick: z.infer<typeof ExtensionPickSchema>,
    beforeSend: () => Promise<void>,
    assertAuthority: () => void,
  ) => {
    const body = EXTENSION_CLIENT_OPERATIONS.captures.request.parse({
      id: crypto.randomUUID(),
      origin: binding.origin,
      key: binding.key,
      receiverId: binding.receiverId,
      pick,
    });

    const active = await assertPairing(binding.pairingId);
    const assertCurrent = pairingAuthority(active.id);

    await beforeSend();
    await assertPairing(binding.pairingId);
    assertCurrent();
    assertAuthority();

    const controller = new AbortController();

    captures.set(binding.tabId, controller);

    try {
      const response = await authenticated('captures', body, {
        pairingId: active.id,
        assertAuthority,
        controller,
      });

      assertCurrent();
      assertAuthority();

      if (response.id !== body.id) {
        throw new Error(
          'Visor returned an invalid capture confirmation. Check the desktop draft before trying again.',
        );
      }
    } finally {
      if (captures.get(binding.tabId) === controller) captures.delete(binding.tabId);
    }
  };

  const revoked = async () => {
    const reset = authority.revokePairing();

    for (const controller of pending) controller.abort();

    await ready;

    if (pairing && !(await allowed(pairing.origin))) await clear();

    await reset;
  };

  return {
    current,
    pair,
    forget,
    assertPairing,
    pairingAuthority,
    instances,
    discover,
    destination,
    capture,
    registerControl: async (
      binding: Binding,
      body: ExtensionClientRequest<'control-grant'>,
      assertAuthority: () => void,
    ) => {
      const active = await assertPairing(binding.pairingId);
      const assertCurrent = pairingAuthority(active.id);

      assertCurrent();
      assertAuthority();

      const response = await request(active.origin, 'control-grant', body, active.token);

      const revoke = () =>
        request(active.origin, 'control-revoke', { grantId: response.grantId }, active.token);

      try {
        assertCurrent();
        assertAuthority();
      } catch (error) {
        await revoke().catch(logFailure('could not revoke a late control grant'));
        throw error;
      }

      return { ...response, revoke };
    },
    request: authenticated,
    revoked,
  };
};

export type Backend = ReturnType<typeof createBackend>;
