import { getLogger } from '@logtape/logtape';
import {
  ExtensionControlExecuteSchema,
  ExtensionControlGrantSchema,
  ExtensionControlLookupSchema,
  ExtensionControlRefusedError,
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import type { ExtensionControlAction } from '@visor/shared/browser/browser-extension-control';

import type { LinkCaller } from '~/server/link/group-document';
import type { LinkService } from '~/server/link/service';

import { createExtensionControl } from './control';

type Options = {
  origin: string;
  link: Pick<LinkService, 'view' | 'current' | 'extensionRequest'>;
  known: (origin: string, key: string, authorized: () => Promise<boolean>) => Promise<boolean>;
};

const unavailable = () =>
  new ExtensionControlRefusedError(
    'Enable Allow agent control for a tab connected to this conversation. List them with the list action of the connected_tab tool and select its grantId when multiple tabs are approved.',
  );

export const createExtensionControlService = (options: Options) => {
  const { link, origin } = options;
  const listeners = new Set<(key: string) => void>();

  // Only this instance's conversations; a linked one reads its own tabs from here when it fetches.
  const broker = createExtensionControl({
    onChange: (grantOrigin, key) => {
      if (grantOrigin === origin) for (const listener of listeners) listener(key);
    },
  });

  const member = (url: string) => {
    const group = link.view();

    return (
      group.linked && group.members.some((entry) => entry.url === url && entry.url !== group.self)
    );
  };

  const destination = (url: string) => url === origin || member(url);

  const remoteList = async (url: string, key: string, signal?: AbortSignal) => {
    if (!member(url)) throw unavailable();

    const result = await link.extensionRequest(url, LINK_EXTENSION_CONTROL_LIST, { key }, signal);

    if (!member(url)) throw unavailable();

    return result;
  };

  const candidates = async (key: string, signal?: AbortSignal) => {
    const local = await broker.list(origin, key);
    const group = link.view();
    const peers = group.linked ? group.members.filter((entry) => entry.url !== group.self) : [];

    const remote = await Promise.all(
      peers.map(async ({ url }) => {
        try {
          return { url, ...(await remoteList(url, key, signal)) };
        } catch (error) {
          signal?.throwIfAborted();
          getLogger(['visor', 'browser-extension']).warn(
            'Could not discover linked tabs: {error}',
            {
              error,
            },
          );

          return { url, grants: [] };
        }
      }),
    );

    signal?.throwIfAborted();

    return [{ url: origin, ...local }, ...remote].flatMap(({ url, grants }) =>
      grants.map((tab) => ({ url, ...tab })),
    );
  };

  return {
    list: async (key: string, signal?: AbortSignal) => ({
      grants: (await candidates(key, signal)).map(({ url: _url, ...tab }) => tab),
    }),
    grant: async (pairingId: string, input: unknown, authorized: () => Promise<boolean>) => {
      const grant = ExtensionControlGrantSchema.parse(input);

      return broker.grant({
        pairingId,
        origin: grant.origin,
        key: grant.key,
        page: grant.page,
        authorized: async () =>
          destination(grant.origin) &&
          (await authorized()) &&
          (await options.known(grant.origin, grant.key, authorized)) &&
          destination(grant.origin) &&
          (await authorized()),
      });
    },
    poll: broker.poll,
    result: broker.result,
    revoke: broker.revoke,
    revokePairing: broker.revokePairing,
    subscribe: (listener: (key: string) => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    close: broker.close,
    linkedList: async (sender: LinkCaller, input: unknown) => {
      const { key } = ExtensionControlLookupSchema.parse(input);
      const result = await broker.list(sender.url, key);

      if (!link.current(sender)) throw unavailable();

      return result;
    },
    linkedExecute: async (sender: LinkCaller, input: unknown, signal?: AbortSignal) => {
      const { key, grantId, action } = ExtensionControlExecuteSchema.parse(input);
      const result = await broker.execute(sender.url, key, grantId, action, signal);

      if (result.type === 'error' && result.code === 'refused') return result;

      if (!link.current(sender)) return { type: 'error', code: 'uncertain' } as const;

      return result;
    },
    execute: async (
      key: string,
      action: ExtensionControlAction,
      signal?: AbortSignal,
      grantId?: string,
    ) => {
      if (grantId) {
        const local = await broker.list(origin, key);

        if (local.grants.some((tab) => tab.grantId === grantId)) {
          return broker.execute(origin, key, grantId, action, signal);
        }
      }

      const available = (await candidates(key, signal)).filter(
        (tab) => !grantId || tab.grantId === grantId,
      );

      const selected = available[0];

      if (available.length > 1) {
        throw new ExtensionControlRefusedError(
          'Several tabs are already approved. List them with the list action of the connected_tab tool and pass an existing grantId for the intended tab. No action was dispatched.',
        );
      }

      if (!selected) throw unavailable();

      if (selected.url === origin) {
        return broker.execute(origin, key, selected.grantId, action, signal);
      }

      if (!member(selected.url)) throw unavailable();

      // Never try another source after dispatch, even when the response is lost.
      const output = await link.extensionRequest(
        selected.url,
        LINK_EXTENSION_CONTROL_EXECUTE,
        { key, grantId: selected.grantId, action },
        signal,
      );

      if (output.type === 'error' && output.code === 'refused') return output;

      try {
        const current = await remoteList(selected.url, key, signal);

        if (current.grants.some((tab) => tab.grantId === selected.grantId)) return output;
      } catch (error) {
        signal?.throwIfAborted();
        getLogger(['visor', 'browser-extension']).warn(
          'Could not recheck linked tab after execution: {error}',
          { error },
        );
      }

      return { type: 'error', code: 'uncertain' } as const;
    },
  };
};
