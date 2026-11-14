import { DEFAULT_APPEARANCE, resolveTheme } from '@visor/shared/appearance/themes';
import { captureOrigin } from '@visor/shared/browser-extension';
import * as z from 'zod/mini';

import { cancelPicker } from '../capture/picker';
import { logFailure } from '../log';
import { visorOrigin } from '../origins';
import { type Binding, BindingSchema, conversationTitle } from '../protocol';
import type { Authority } from './authority';
import type { Backend } from './backend';
import { createStorageWriter } from './storage';

const PendingSchema = z.strictObject({
  nonce: z.uuid(),
  documentId: z.string(),
  expires: z.number(),
});

const EntrySchema = z.strictObject({
  binding: BindingSchema,
  pending: z.optional(PendingSchema),
  error: z.nullable(z.string()),
});

type StoredEntry = z.infer<typeof EntrySchema>;

export type ConnectionEntry = Readonly<Omit<StoredEntry, 'binding' | 'pending'>> & {
  readonly binding: Readonly<Binding>;
  readonly pending?: Readonly<StoredEntry['pending']>;
};

const PREFIX = 'visor-connection:';

// Chrome's toolbar can't read the page's tokens, so the badge takes Visor's default palette.
const { palette } = resolveTheme(DEFAULT_APPEARANCE);

const hasOrigin = (value: string | undefined, origin: string) =>
  value !== undefined && captureOrigin(value) === origin;

export const createConnections = (
  api: Pick<typeof chrome, 'storage' | 'tabs' | 'scripting' | 'action'>,
  authority: Authority,
  backend: Pick<
    Backend,
    'assertPairing' | 'pairingAuthority' | 'discover' | 'destination' | 'current'
  >,
) => {
  const entries = new Map<number, StoredEntry>();
  const initial = authority.pairing();
  const persist = createStorageWriter();

  const badge = async (tabId: number, { control = false } = {}) => {
    const title = conversationTitle(entries.get(tabId)?.binding.title);

    let look = { text: '', color: palette.teal, title: 'Visor' };

    if (entries.has(tabId))
      look = control
        ? { text: 'Ctrl', color: palette.yellow, title: `Visor: agent control is on for ${title}` }
        : { text: 'Visor', color: palette.teal, title: `Visor: connected to ${title}` };

    await Promise.all([
      api.action.setBadgeText({ tabId, text: look.text }),
      api.action.setBadgeBackgroundColor({ tabId, color: look.color }),
      api.action.setBadgeTextColor({ tabId, color: palette.bg }),
      api.action.setTitle({ tabId, title: look.title }),
    ]).catch(logFailure('could not update a tab badge'));
  };

  const ready = Promise.all([api.storage.session.get(null), backend.current()]).then(
    async ([stored, pairing]) => {
      const discarded: string[] = [];

      for (const [key, value] of Object.entries(stored)) {
        if (!key.startsWith(PREFIX)) continue;

        const parsed = EntrySchema.safeParse(value);

        if (
          parsed.success &&
          pairing &&
          parsed.data.binding.pairingId === pairing.id &&
          key === `${PREFIX}${parsed.data.binding.tabId}` &&
          initial.current()
        ) {
          entries.set(parsed.data.binding.tabId, parsed.data);
        } else {
          discarded.push(key);
        }
      }

      if (discarded.length) await api.storage.session.remove(discarded);

      const tabIds = [
        ...entries.keys(),
        ...discarded.map((key) => Number(key.slice(PREFIX.length))),
      ];

      await Promise.all(tabIds.filter(Number.isInteger).map((tabId) => badge(tabId)));
    },
  );

  const save = async (entry: StoredEntry) => {
    await persist(async () => {
      if (entries.get(entry.binding.tabId) !== entry) return;

      await api.storage.session.set({ [`${PREFIX}${entry.binding.tabId}`]: entry });
    });
  };

  const stopPicker = async (entry: StoredEntry) => {
    const pending = entry.pending;

    delete entry.pending;

    if (!pending) return;

    try {
      await save(entry);
    } finally {
      await api.scripting
        .executeScript({
          target: { tabId: entry.binding.tabId, documentIds: [pending.documentId] },
          world: 'ISOLATED',
          func: cancelPicker,
        })
        .catch(logFailure('could not cancel an element picker'));
    }
  };

  const disconnect = async (tabId: number) => {
    authority.revokeTab(tabId);
    await ready;

    const entry = entries.get(tabId);

    entries.delete(tabId);
    await persist(() => api.storage.session.remove(`${PREFIX}${tabId}`));
    await badge(tabId);

    if (entry) await stopPicker(entry);
  };

  authority.onRevoke(async (revocation) => {
    if (revocation.scope !== 'pairing') return;

    await ready;
    await Promise.all([...entries.keys()].map(disconnect));
  });

  const valid = async (binding: Binding) => {
    try {
      const source = await api.tabs.get(binding.tabId);

      if (
        !hasOrigin(source.url, binding.sourceOrigin) ||
        (source.pendingUrl && !hasOrigin(source.pendingUrl, binding.sourceOrigin))
      )
        return false;

      await backend.assertPairing(binding.pairingId);

      return true;
    } catch {
      return false;
    }
  };

  const get = async (tabId: number): Promise<ConnectionEntry | null> => {
    await ready;

    const entry = entries.get(tabId);

    if (!entry) return null;

    if (!(await valid(entry.binding))) {
      if (entries.get(tabId) === entry) await disconnect(tabId);

      return null;
    }

    if (entry.pending && entry.pending.expires <= Date.now()) {
      await stopPicker(entry);
      entry.error = 'Element selection timed out. Try again.';
      await save(entry);
    }

    return entries.get(tabId) === entry ? entry : null;
  };

  const state = async (tabId: number) => {
    const entry = await get(tabId);

    return {
      binding: entry?.binding ?? null,
      picking: Boolean(entry?.pending),
      error: entry?.error ?? null,
    };
  };

  const entryAuthority = (entry: ConnectionEntry) => {
    const { tabId, pairingId } = entry.binding;
    const lease = authority.connection(tabId);
    const assertPairing = backend.pairingAuthority(pairingId);

    return () => {
      assertPairing();

      if (entries.get(tabId) !== entry || !lease.current()) {
        throw new Error('The connection changed. Nothing was imported.');
      }
    };
  };

  const assertCurrent = async (entry: ConnectionEntry) => {
    const assertAuthority = entryAuthority(entry);

    if ((await get(entry.binding.tabId)) !== entry)
      throw new Error('The connection changed. Reconnect and try again.');

    assertAuthority();
  };

  const discover = async (origin: string) => backend.discover(visorOrigin(origin));

  const context = (binding: Binding) =>
    backend.destination(binding.origin, binding.key, binding.pairingId, binding.receiverId);

  const connect = async (tabId: number, origin: string, key: string, receiverId: string) => {
    const disconnected = disconnect(tabId);
    const lease = authority.connection(tabId);

    await disconnected;

    const pairing = await backend.current();

    if (!pairing) throw new Error('Connect the extension to Visor first.');

    const assertPairing = backend.pairingAuthority(pairing.id);

    visorOrigin(origin);

    const source = await api.tabs.get(tabId);

    if (!source.url || source.pendingUrl)
      throw new Error('Choose a loaded HTTP or HTTPS source page.');

    const sourceOrigin = captureOrigin(source.url);
    const conversation = await backend.destination(origin, key, pairing.id, receiverId);

    const entry: ConnectionEntry = {
      binding: {
        tabId,
        sourceOrigin,
        pairingId: pairing.id,
        receiverId: conversation.receiverId,
        origin,
        key: conversation.key,
        title: conversation.title,
      },
      error: null,
    };

    if (!(await valid(entry.binding)) || !lease.current())
      throw new Error('The connection changed while connecting. Try again.');

    assertPairing();
    entries.set(tabId, entry);
    await save(entry);
    await badge(tabId);
  };

  /** A tab closed, navigated or reached `url`; a binding it can't keep is let go. */
  const changed = async (
    tabId: number,
    {
      closed = false,
      navigated = false,
      url,
    }: { closed?: boolean; navigated?: boolean; url?: string },
  ) => {
    authority.tabChanged(tabId);
    await ready;

    const entry = entries.get(tabId);

    if (!entry) return;

    let crossedOrigin = false;

    if (url !== undefined) {
      try {
        crossedOrigin = !hasOrigin(url, entry.binding.sourceOrigin);
      } catch {
        crossedOrigin = true;
      }
    }

    if (closed || crossedOrigin || !(await valid(entry.binding))) {
      if (entries.get(tabId) === entry) await disconnect(tabId);
    } else if (navigated) {
      await stopPicker(entry);
    }
  };

  return {
    get,
    state,
    setError: async (entry: ConnectionEntry, error: string | null) => {
      const stored = entries.get(entry.binding.tabId);

      if (stored !== entry) return;

      stored.error = error;
      await save(stored);
    },
    picker: async (entry: ConnectionEntry, pending?: z.infer<typeof PendingSchema>) => {
      const stored = entries.get(entry.binding.tabId);

      if (stored !== entry) throw new Error('The connection changed.');

      stored.pending = pending;

      if (pending) stored.error = null;

      await save(stored);
    },
    disconnect,
    context,
    assertCurrent,
    authority: entryAuthority,
    discover,
    connect,
    changed,
    stopPicker: async (entry: ConnectionEntry) => {
      const stored = entries.get(entry.binding.tabId);

      if (stored === entry) await stopPicker(stored);
    },
    badge,
  };
};
