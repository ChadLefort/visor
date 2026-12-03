import { decodeExtensionCode, EXTENSION_LIMITS } from '@visor/shared/browser/browser-extension';

import { logFailure } from '../log';
import { permissionPattern } from '../origins';
import { PairingDraftSchema } from '../protocol';
import type { PairingDraft } from '../protocol';
import type { Backend } from './backend';
import { createStorageWriter } from './storage';

const DRAFT_KEY = 'visor-pairing-draft';

type Pairing = Awaited<ReturnType<Backend['pair']>>;

const failureMessage = (error: unknown) =>
  error instanceof Error
    ? error.message.slice(0, EXTENSION_LIMITS.title)
    : 'Pairing failed. Generate a new connection code and try again.';

/**
 * The connection code the popup is typing, kept in session storage because Chrome's host access
 * prompt closes the popup. Once access arrives, the worker finishes pairing with it.
 */
export const createPairingDraft = (
  api: Pick<typeof chrome, 'storage' | 'permissions'>,
  backend: Backend,
) => {
  const persist = createStorageWriter();
  let connecting: { code: string; result: Promise<Pairing> } | null = null;
  let finished: { code: string; id: string } | null = null;

  const load = async () => {
    const parsed = PairingDraftSchema.safeParse(
      (await api.storage.session.get(DRAFT_KEY))[DRAFT_KEY],
    );

    return parsed.success ? parsed.data : null;
  };

  const store = (draft: PairingDraft | null) =>
    draft ? api.storage.session.set({ [DRAFT_KEY]: draft }) : api.storage.session.remove(DRAFT_KEY);

  const read = async () => {
    await persist(async () => {});

    return load();
  };

  const write = (draft: PairingDraft | null) => persist(() => store(draft));

  // Settles the draft for `code` only, so a late result can't overwrite a newer code.
  const settle = (code: string, next: PairingDraft | null) =>
    persist(async () => {
      if ((await load())?.code === code) await store(next);
    }).catch(logFailure('could not update the pairing draft'));

  const start = async (code: string) => {
    const current = await backend.current();

    // The popup and the grant can both ask for the same code; a redeemed code only works once.
    if (finished?.code === code && current?.id === finished.id) return current;

    await write({ code, error: null });

    try {
      const pairing = await backend.pair(code);

      finished = { code, id: pairing.id };
      await settle(code, null);

      return pairing;
    } catch (error) {
      await settle(code, { code, error: failureMessage(error) });
      throw error;
    }
  };

  const pair = async (code: string) => {
    if (connecting?.code === code) return connecting.result;

    const result = start(code);

    connecting = { code, result };

    try {
      return await result;
    } finally {
      if (connecting?.result === result) connecting = null;
    }
  };

  const resume = async () => {
    const draft = await read();

    if (!draft || draft.error || connecting || (await backend.current())) return;

    const origin = (() => {
      try {
        return decodeExtensionCode(draft.code).origin;
      } catch {
        return null;
      }
    })();

    if (!origin || !(await api.permissions.contains({ origins: [permissionPattern(origin)] }))) {
      return;
    }

    await pair(draft.code);
  };

  const status = async () => ({ draft: await read(), connecting: connecting !== null });

  return {
    status,
    save: async (code: string) => {
      await write(code ? { code, error: null } : null);

      return status();
    },
    pair,
    resume,
  };
};
