import {
  captureOrigin,
  EXTENSION_LIMITS,
  EXTENSION_PICK_LIMITS,
  EXTENSION_PICKER_MS,
} from '@visor/shared/browser/browser-extension';
import { MAX_PICK_HTML } from '@visor/shared/browser/browser-pick';

import manifest from '../manifest.json';
import { prepareDomCapture } from './capture/dom';
import { installPicker } from './capture/picker';
import { PickerResultSchema } from './capture/picker-result';
import type { PickerResult } from './capture/picker-result';
import { createCapture } from './capture/screenshot';
import { sameViewport } from './capture/viewport';
import { createAuthority } from './connection/authority';
import { createBackend } from './connection/backend';
import { createConnections } from './connection/bindings';
import type { ConnectionEntry } from './connection/bindings';
import { createPairingDraft } from './connection/draft';
import { createControl } from './control/controller';
import { logFailure } from './log';
import { PopupRequestSchema } from './popup-protocol';
import type { PopupAction, PopupCommand, PopupRequest, PopupResponse } from './popup-protocol';

const isPopupSender = (
  sender: chrome.runtime.MessageSender,
  runtime: Pick<typeof chrome.runtime, 'id' | 'getURL'>,
) =>
  sender.id === runtime.id &&
  !sender.tab &&
  sender.url === runtime.getURL(manifest.action.default_popup);

const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message.slice(0, EXTENSION_LIMITS.title)
    : 'The capture failed. Reconnect and try again.';

type CaptureParts = {
  api: typeof chrome;
  backend: ReturnType<typeof createBackend>;
  connections: ReturnType<typeof createConnections>;
  screenshots: ReturnType<typeof createCapture>;
  capturing: Set<number>;
};

type SourceSnapshot = Awaited<ReturnType<CaptureParts['screenshots']['snapshot']>>;

const assertSourceUnmoved = async (
  { connections, screenshots }: CaptureParts,
  entry: ConnectionEntry,
  assertAuthority: () => void,
  source: SourceSnapshot,
) => {
  await connections.assertCurrent(entry);

  const final = await screenshots.snapshot(entry.binding, assertAuthority, source.documentId);

  if (
    final.windowId !== source.windowId ||
    final.url !== source.url ||
    !sameViewport(final, source)
  ) {
    throw new Error('The source page moved. Nothing was imported.');
  }

  await connections.assertCurrent(entry);
};

const importCapture = async (
  parts: CaptureParts,
  entry: ConnectionEntry,
  selection?: NonNullable<PickerResult['result']>,
  documentId?: string,
) => {
  const { backend, connections, screenshots, capturing } = parts;
  const binding = entry.binding;
  const assertAuthority = connections.authority(entry);

  if (capturing.has(binding.tabId)) throw new Error('A capture is already in progress.');

  capturing.add(binding.tabId);

  try {
    const source = await screenshots.snapshot(binding, assertAuthority, documentId);
    const sourceEpoch = screenshots.epoch(binding.tabId, source.windowId);

    const assertSameTab = () => {
      if (sourceEpoch !== screenshots.epoch(binding.tabId, source.windowId)) {
        throw new Error('The source tab changed. Nothing was imported.');
      }
    };

    await connections.context(binding);

    await connections.assertCurrent(entry);

    const pick = await screenshots.capture(binding, {
      selection,
      documentId: source.documentId,
      viewport: source,
      assertAuthority,
    });

    await connections.assertCurrent(entry);
    assertSameTab();

    await backend.capture(
      binding,
      pick,
      () => assertSourceUnmoved(parts, entry, assertAuthority, source),
      () => {
        assertAuthority();
        assertSameTab();
      },
    );
    await connections.setError(entry, null);
  } finally {
    capturing.delete(binding.tabId);
  }
};

const startPick = async (
  { api, connections, screenshots, capturing }: CaptureParts,
  entry: ConnectionEntry,
) => {
  const assertAuthority = connections.authority(entry);

  if (capturing.has(entry.binding.tabId)) throw new Error('A capture is already in progress.');

  await connections.stopPicker(entry);

  await connections.context(entry.binding);

  const source = await screenshots.snapshot(entry.binding, assertAuthority);

  await connections.assertCurrent(entry);

  const pending = {
    nonce: crypto.randomUUID(),
    documentId: source.documentId,
    expires: Date.now() + EXTENSION_PICKER_MS,
  };

  await connections.picker(entry, pending);

  try {
    assertAuthority();

    await prepareDomCapture(api, entry.binding.tabId, source.documentId);
    assertAuthority();

    const results = await api.scripting.executeScript({
      target: { tabId: entry.binding.tabId, documentIds: [source.documentId] },
      world: 'ISOLATED',
      func: installPicker,
      args: [
        pending.nonce,
        { maxHtml: MAX_PICK_HTML, expiresAt: pending.expires, limits: EXTENSION_PICK_LIMITS },
      ],
    });

    if (
      results.length !== 1 ||
      results[0]?.frameId !== 0 ||
      results[0]?.documentId !== source.documentId
    ) {
      throw new Error('The source document changed. Try again.');
    }

    await connections.assertCurrent(entry);
  } catch (error) {
    await connections.stopPicker(entry);
    throw error;
  }
};

const createCaptureActions = (
  api: typeof chrome,
  backend: ReturnType<typeof createBackend>,
  connections: ReturnType<typeof createConnections>,
  screenshots: ReturnType<typeof createCapture>,
) => {
  const parts: CaptureParts = { api, backend, connections, screenshots, capturing: new Set() };

  return {
    capture: (
      entry: ConnectionEntry,
      selection?: NonNullable<PickerResult['result']>,
      documentId?: string,
    ) => importCapture(parts, entry, selection, documentId),
    pick: (entry: ConnectionEntry) => startPick(parts, entry),
  };
};

type WorkerParts = Omit<CaptureParts, 'api' | 'capturing'> & {
  control: ReturnType<typeof createControl>;
  actions: ReturnType<typeof createCaptureActions>;
  draft: ReturnType<typeof createPairingDraft>;
};

const popupHandlers = (
  { backend, connections, control, actions, draft }: WorkerParts,
  withState: (tabId: number) => Promise<PopupResponse>,
): { [A in PopupAction]: (request: PopupCommand<A>) => Promise<PopupResponse> } => {
  const fromSource = async (tabId: number, act: (entry: ConnectionEntry) => Promise<void>) => {
    const entry = await connections.get(tabId);

    if (!entry) throw new Error('Connect this source tab to a Visor conversation first.');

    await act(entry);

    return withState(tabId);
  };

  return {
    'pair-status': async () => ({ ok: true, pairing: await backend.current() }),
    pair: async ({ code }) => ({ ok: true, pairing: await draft.pair(code) }),
    'pair-draft': async () => ({ ok: true, ...(await draft.status()) }),
    'save-draft': async ({ code }) => ({ ok: true, ...(await draft.save(code)) }),
    forget: async () => {
      await backend.forget();

      return { ok: true, pairing: null };
    },
    instances: async () => ({ ok: true, instances: await backend.instances() }),
    discover: async ({ origin }) => ({ ok: true, ...(await connections.discover(origin)) }),
    status: ({ tabId }) => withState(tabId),
    'set-control': async ({ tabId, enabled }) => {
      await control.set(tabId, enabled);

      return withState(tabId);
    },
    disconnect: async ({ tabId }) => {
      await connections.disconnect(tabId);

      return withState(tabId);
    },
    connect: async ({ tabId, origin, key, receiverId }) => {
      await connections.connect(tabId, origin, key, receiverId);

      return withState(tabId);
    },
    capture: ({ tabId }) =>
      fromSource(tabId, async (entry) => {
        await connections.stopPicker(entry);
        await actions.capture(entry);
      }),
    pick: ({ tabId }) => fromSource(tabId, (entry) => actions.pick(entry)),
  };
};

const claimPick = async (
  api: typeof chrome,
  connections: WorkerParts['connections'],
  message: PickerResult,
  sender: chrome.runtime.MessageSender,
) => {
  const tabId = sender.tab?.id;

  if (
    sender.id !== api.runtime.id ||
    tabId === undefined ||
    sender.frameId !== 0 ||
    !sender.documentId ||
    sender.documentLifecycle !== 'active' ||
    !sender.url
  ) {
    throw new Error('Untrusted picker result.');
  }

  const entry = await connections.get(tabId);
  const pending = entry?.pending;

  if (
    !entry ||
    !pending ||
    pending.nonce !== message.nonce ||
    pending.documentId !== sender.documentId ||
    pending.expires <= Date.now() ||
    captureOrigin(sender.url) !== entry.binding.sourceOrigin
  ) {
    throw new Error('This element selection is no longer active.');
  }

  await connections.picker(entry);

  return { tabId, entry, documentId: sender.documentId };
};

const capturePicked = async (
  api: typeof chrome,
  { connections, actions }: WorkerParts,
  message: PickerResult,
  sender: chrome.runtime.MessageSender,
) => {
  const { tabId, entry, documentId } = await claimPick(api, connections, message, sender);

  if (message.result) {
    try {
      await actions.capture(entry, message.result, documentId);
    } catch (error) {
      await connections.setError(entry, errorMessage(error));
      throw error;
    }
  }

  return tabId;
};

const registerListeners = (
  api: typeof chrome,
  handle: (message: unknown, sender: chrome.runtime.MessageSender) => Promise<PopupResponse>,
  { backend, connections, screenshots, control, draft }: WorkerParts,
) => {
  api.runtime.onMessage.addListener((message: unknown, sender, respond) => {
    void handle(message, sender).then(respond);

    return true;
  });
  api.tabs.onActivated.addListener(({ windowId }) => {
    screenshots.activated(windowId);
  });
  api.tabs.onUpdated.addListener((tabId, change, tab) => {
    const navigated = change.status === 'loading' || Boolean(change.url);

    if (tab && !tab.url && !tab.pendingUrl) control.revoke(tabId);
    else {
      control.changed(tabId, {
        url: change.url ?? tab?.url,
        pendingUrl: tab?.pendingUrl,
        navigated,
      });
    }

    screenshots.updated(tabId);
    void connections
      .changed(tabId, { navigated, url: change.url })
      .catch(logFailure('could not recheck a changed tab'));
  });
  api.tabs.onRemoved.addListener((tabId) => {
    control.revoke(tabId);
    screenshots.tabClosed(tabId);
    void connections
      .changed(tabId, { closed: true })
      .catch(logFailure('could not forget a closed tab'));
  });
  api.windows.onRemoved.addListener((windowId) => {
    screenshots.windowClosed(windowId);
  });
  // Chrome's host access prompt closes the popup, so the grant finishes pairing here.
  api.permissions.onAdded.addListener(() => {
    void draft.resume().catch(logFailure('could not pair after host access was granted'));
  });
  api.permissions.onRemoved.addListener(() => {
    void backend.revoked().catch(logFailure('could not finish revoking host access'));
  });
};

export const createWorker = (api: typeof chrome, fetcher: typeof fetch = fetch) => {
  const authority = createAuthority();
  const backend = createBackend(api, authority, fetcher);
  const connections = createConnections(api, authority, backend);
  const screenshots = createCapture(api);
  const control = createControl(api, authority, backend, connections, screenshots);
  const actions = createCaptureActions(api, backend, connections, screenshots);
  const draft = createPairingDraft(api, backend);
  const parts: WorkerParts = { backend, connections, screenshots, control, actions, draft };

  const state = async (tabId: number) => ({
    ...(await connections.state(tabId)),
    control: control.state(tabId),
  });

  const withState = async (tabId: number) => ({ ok: true as const, state: await state(tabId) });

  const handlers = popupHandlers(parts, withState);

  const run = <A extends PopupAction>(action: A, request: PopupCommand<A>) =>
    handlers[action](request);

  const popup = (request: PopupRequest) => run(request.action, request);

  const handle = async (
    message: unknown,
    sender: chrome.runtime.MessageSender,
  ): Promise<PopupResponse> => {
    try {
      if (isPopupSender(sender, api.runtime)) {
        const request = PopupRequestSchema.safeParse(message);

        if (!request.success) throw new Error('Invalid popup command.');

        return await popup(request.data);
      }

      const result = PickerResultSchema.safeParse(message);

      if (!result.success) throw new Error('Only the extension popup can issue commands.');

      return await withState(await capturePicked(api, parts, result.data, sender));
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  };

  return { handle, register: () => registerListeners(api, handle, parts) };
};

if (typeof chrome !== 'undefined' && chrome.runtime?.id) createWorker(chrome).register();
