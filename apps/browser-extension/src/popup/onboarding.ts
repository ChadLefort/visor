import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { decodeExtensionCode } from '@visor/shared/browser-extension';
import { useState } from 'react';

import { logFailure } from '../log';
import { permissionPattern } from '../origins';
import type { PairingDraft } from '../protocol';
import { ACCESS_QUERY, DRAFT_QUERY, errorMessage, PAIRING_QUERY, request } from './state';

export type DraftStatus = { draft: PairingDraft | null; connecting: boolean };

export type PairingStep = 'code' | 'checking' | 'access' | 'connect' | 'connecting';

const connectionOrigin = (code: string) => {
  try {
    return decodeExtensionCode(code.trim()).origin;
  } catch {
    // An invalid code has no trusted origin to preview before pairing.

    return undefined;
  }
};

/** First-run pairing: paste a code, let Chrome reach the backend it names, then pair. */
export const pairingStep = ({
  origin,
  access,
  connecting,
}: {
  origin: string | undefined;
  access: boolean | undefined;
  connecting: boolean;
}): PairingStep => {
  if (connecting) return 'connecting';

  if (!origin) return 'code';

  if (access === undefined) return 'checking';

  return access ? 'connect' : 'access';
};

const accessDenied = (origin: string) =>
  `Chrome didn’t allow access to ${new URL(origin).hostname}. Choose Allow access and approve Chrome’s prompt to connect.`;

export const usePairingDraft = () =>
  useQuery({
    queryKey: DRAFT_QUERY,
    queryFn: async (): Promise<DraftStatus> => {
      const { draft, connecting } = await request({ action: 'pair-draft' });

      return { draft, connecting };
    },
    refetchInterval: 2000,
  });

export const usePairingSteps = (value: string, status: DraftStatus) => {
  const client = useQueryClient();
  const code = value.trim();
  const origin = connectionOrigin(code);
  const accessKey = [...ACCESS_QUERY, origin];
  const [denied, setDenied] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const access = useQuery({
    queryKey: accessKey,
    enabled: Boolean(origin),
    queryFn: () =>
      origin ? chrome.permissions.contains({ origins: [permissionPattern(origin)] }) : false,
  });

  const pairing = useMutation({
    mutationFn: async (next: string) => {
      const response = await request({ action: 'pair', code: next });

      if (!response.pairing) throw new Error('Visor did not confirm the desktop connection.');

      return response.pairing;
    },
    onSuccess: (connected) => {
      client.setQueryData(PAIRING_QUERY, connected);
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: DRAFT_QUERY });
    },
  });

  const save = (next: string) => {
    setDenied(null);
    pairing.reset();
    client.setQueryData<DraftStatus>(DRAFT_QUERY, {
      draft: next ? { code: next, error: null } : null,
      connecting: status.connecting,
    });
    void request({ action: 'save-draft', code: next }).catch(
      logFailure('could not save the connection code'),
    );
  };

  const allow = () => {
    if (!origin) return;

    setDenied(null);
    setAsking(true);
    // Chrome only prompts during the press. Its prompt can close the popup, and then the worker
    // pairs with the saved code once access arrives.
    void chrome.permissions
      .request({ origins: [permissionPattern(origin)] })
      .then(
        (granted) => {
          client.setQueryData(accessKey, granted);

          if (granted) pairing.mutate(code);
          else setDenied(accessDenied(origin));
        },
        (error: unknown) => setDenied(errorMessage(error)),
      )
      .finally(() => setAsking(false));
  };

  const step = pairingStep({
    origin,
    access: access.data,
    connecting: asking || pairing.isPending || status.connecting,
  });

  const draftError = status.draft?.code === value ? status.draft.error : null;

  const error =
    denied ??
    (pairing.error ? errorMessage(pairing.error) : null) ??
    draftError ??
    (access.error ? errorMessage(access.error) : null);

  return { origin, step, error, save, allow, connect: () => pairing.mutate(code) };
};
