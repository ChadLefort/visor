import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { captureOrigin } from '@visor/shared/browser/browser-extension';
import { useEffect, useState } from 'react';
import type * as z from 'zod/mini';

import { POPUP_OPERATIONS, PopupFailureSchema } from '../popup-protocol';
import type { ConnectionState, PopupAction, PopupRequest, PopupSuccess } from '../popup-protocol';

const SUCCESSES: { [N in PopupAction]: { success: z.ZodMiniType<PopupSuccess<N>> } } =
  POPUP_OPERATIONS;

const ROOT = 'extension';

export const PAIRING_QUERY = [ROOT, 'pairing'] as const;
export const DRAFT_QUERY = [ROOT, 'draft'] as const;
export const ACCESS_QUERY = [ROOT, 'access'] as const;
const SOURCE_QUERY = [ROOT, 'source'] as const;
const pairingKey = (pairingId: string) => [ROOT, pairingId] as const;

const EMPTY_STATE: ConnectionState = {
  binding: null,
  picking: false,
  error: null,
  control: { enabled: false, status: 'off', error: null },
};

export const errorMessage = (error: unknown) => {
  if (typeof error === 'string') return error;

  return error instanceof Error ? error.message : 'The extension could not complete this action.';
};

export const request = async <N extends PopupRequest['action']>(
  command: Extract<PopupRequest, { action: N }>,
) => {
  const reply: unknown = await chrome.runtime.sendMessage(command);
  const failure = PopupFailureSchema.safeParse(reply);

  if (failure.success) throw new Error(failure.data.error);

  const response = SUCCESSES[command.action].success.safeParse(reply);

  if (!response.success) {
    throw new Error('Invalid extension reply. Reload the extension and try again.');
  }

  return response.data;
};

export const usePairing = () =>
  useQuery({
    queryKey: PAIRING_QUERY,
    queryFn: async () => (await request({ action: 'pair-status' })).pairing,
    refetchInterval: 2000,
  });

const useSourceTab = () => {
  const client = useQueryClient();
  const [ended, setEnded] = useState<string | null>(null);

  const query = useQuery({
    queryKey: SOURCE_QUERY,
    queryFn: async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab?.url || tab.id === undefined || !Number.isInteger(tab.id) || tab.id < 0) return null;

      try {
        return { tabId: tab.id, origin: captureOrigin(tab.url) };
      } catch {
        // Not a page Visor can capture, such as chrome:// or one with credentials in its URL.
        return null;
      }
    },
  });

  const source = query.data;

  useEffect(() => {
    const clear = (reason: string) => {
      client.setQueryData(SOURCE_QUERY, null);
      setEnded(reason);
    };

    const removed = (tabId: number) => {
      if (tabId === source?.tabId) {
        clear('The source tab closed. Open the extension on another page.');
      }
    };

    const updated = (tabId: number, change: chrome.tabs.OnUpdatedInfo) => {
      if (tabId !== source?.tabId || !change.url) return;

      if (URL.canParse(change.url) && new URL(change.url).origin === source.origin) return;

      clear('This tab moved to another site. Reopen the extension to use it there.');
    };

    chrome.tabs.onRemoved.addListener(removed);
    chrome.tabs.onUpdated.addListener(updated);

    return () => {
      chrome.tabs.onRemoved.removeListener(removed);
      chrome.tabs.onUpdated.removeListener(updated);
    };
  }, [client, source?.tabId, source?.origin]);

  const unavailable =
    ended ??
    (!query.isPending && !query.error && !source
      ? 'Open a website to capture it. Chrome’s own pages can’t be captured.'
      : null);

  return { source, pending: query.isPending, error: query.error, unavailable };
};

const useCaptureState = (pairingId: string, source: ReturnType<typeof useSourceTab>['source']) => {
  const stateKey = [...pairingKey(pairingId), 'state', source?.tabId];

  const stateQuery = useQuery({
    queryKey: stateKey,
    enabled: Boolean(source),
    queryFn: async () => {
      if (!source) return EMPTY_STATE;

      return (await request({ action: 'status', tabId: source.tabId })).state;
    },
    refetchInterval: 2000,
  });

  return {
    stateKey,
    stateQuery,
    state: source ? (stateQuery.data ?? EMPTY_STATE) : EMPTY_STATE,
  };
};

const useCaptureDestination = (pairingId: string, binding: ConnectionState['binding']) => {
  const [selectedOrigin, setSelectedOrigin] = useState('');

  const instancesQuery = useQuery({
    queryKey: [...pairingKey(pairingId), 'instances'],
    queryFn: async () => (await request({ action: 'instances' })).instances,
  });

  const instances = instancesQuery.data ?? [];

  const origin =
    binding?.origin ??
    (
      instances.find((item) => item.url === selectedOrigin) ??
      instances.find((item) => item.availability !== 'unavailable')
    )?.url ??
    '';

  const conversationsQuery = useQuery({
    queryKey: [...pairingKey(pairingId), 'conversations', origin],
    enabled: Boolean(origin) && !binding,
    refetchInterval: 2000,
    queryFn: () => request({ action: 'discover', origin }),
  });

  return { instancesQuery, instances, origin, conversationsQuery, setSelectedOrigin };
};

export const useCapture = (pairingId: string) => {
  const client = useQueryClient();
  const { source, pending: sourcePending, error: sourceError, unavailable } = useSourceTab();
  const { stateKey, stateQuery, state } = useCaptureState(pairingId, source);

  const { instancesQuery, instances, origin, conversationsQuery, setSelectedOrigin } =
    useCaptureDestination(pairingId, state.binding);

  const [notice, setNotice] = useState<string | null>(null);

  const command = useMutation({
    mutationFn: async (payload: Extract<PopupRequest, { tabId: number }>) =>
      (await request(payload)).state,
    onMutate: () => setNotice(null),
    onSuccess: (next, payload) => {
      client.setQueryData(stateKey, next);

      if (payload.action === 'capture') {
        setNotice('Capture added to draft. Review it in the desktop app before sending.');
      }

      if (payload.action === 'pick') window.close();
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: stateKey });
    },
  });

  return {
    source,
    unavailable,
    state,
    stateKey,
    instances,
    origin,
    conversations: conversationsQuery.data,
    // The first load only: the conversations poll in the background, which shouldn't lock Refresh.
    finding: instancesQuery.isLoading || conversationsQuery.isLoading,
    busy: command.isPending || sourcePending || (Boolean(source) && stateQuery.isPending),
    offline: instancesQuery.isError,
    error: sourceError ?? stateQuery.error ?? instancesQuery.error ?? conversationsQuery.error,
    actionError: command.error ?? state.error,
    notice,
    pendingAction: command.isPending ? command.variables.action : undefined,
    command: command.mutate,
    chooseInstance: (value: string) => {
      setSelectedOrigin(value);
      setNotice(null);
      command.reset();
    },
    refresh: () => {
      command.reset();
      void client.invalidateQueries({ queryKey: pairingKey(pairingId) });
    },
  };
};

export const useForget = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => request({ action: 'forget' }),
    onError: () => {
      void client.invalidateQueries({ queryKey: PAIRING_QUERY });
    },
    onSuccess: () => {
      client.removeQueries({
        predicate: (query) => query.queryKey[0] === ROOT && query.queryKey[1] !== PAIRING_QUERY[1],
      });
      client.setQueryData(PAIRING_QUERY, null);
    },
  });
};
