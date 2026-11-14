import { EXTENSION_LIMITS } from '@visor/shared/browser-extension';
import {
  CONTROL_LEASE_MS,
  CONTROL_POLL_MS,
  CONTROL_TEXT_LIMIT,
  ExtensionControlCommandSchema,
  type ExtensionControlOutput,
} from '@visor/shared/browser-extension-control';
import * as z from 'zod/mini';

import { prepareDomCapture } from '../capture/dom';
import type { createCapture } from '../capture/screenshot';
import type { Authority, Lease } from '../connection/authority';
import type { Backend } from '../connection/backend';
import type { ConnectionEntry, createConnections } from '../connection/bindings';
import { logFailure } from '../log';
import type { ControlState } from '../protocol';
import { controlDom, type DomResult } from './dom';
import { controlImage } from './image';

const DomResultSchema = z.strictObject({
  outcome: z.enum(['not-executed', 'executed', 'unknown']),
  text: z.string().check(z.maxLength(CONTROL_TEXT_LIMIT)),
}) satisfies z.ZodMiniType<DomResult>;

// Commands one grant may send before control has to be enabled again.
const MAX_DISPATCHED = 256;

type Grant = {
  entry: ConnectionEntry;
  lease: Lease;
  generation: string;
  id?: string;
  revoke?: () => Promise<unknown>;
  expires: number;
  status: ControlState['status'];
  controller: AbortController;
  assertPairing: () => void;
  timer?: ReturnType<typeof setTimeout>;
  observation?: { documentId: string; snapshot: string };
  dispatched: Map<string, ExtensionControlOutput>;
};

export const createControl = (
  api: Pick<typeof chrome, 'scripting' | 'tabs'>,
  authority: Authority,
  backend: Pick<Backend, 'request' | 'pairingAuthority' | 'registerControl'>,
  connections: ReturnType<typeof createConnections>,
  screenshots: ReturnType<typeof createCapture>,
) => {
  const grants = new Map<number, Grant>();
  const errors = new Map<number, string>();

  const assert = (grant: Grant) => {
    grant.assertPairing();

    if (!grant.lease.current() || grant.controller.signal.aborted || grant.expires <= Date.now())
      throw new Error('Agent control is off. Enable it again in the popup.');
  };

  const revokeGrant = (grant: Grant) => {
    const revoke = grant.revoke;

    if (!revoke) return;

    delete grant.id;
    delete grant.revoke;
    // The server lease still expires on its own if this request never lands.
    void revoke().catch(logFailure('could not revoke agent control on the server'));
  };

  const teardown = (tabId: number) => {
    const grant = grants.get(tabId);

    grants.delete(tabId);
    errors.delete(tabId);

    if (!grant) return;

    void connections.badge(tabId).catch(logFailure('could not update a control badge'));
    grant.controller.abort();
    clearTimeout(grant.timer);
    grant.observation = undefined;
    revokeGrant(grant);
  };

  authority.onRevoke((revocation) => {
    if (revocation.scope !== 'pairing') {
      teardown(revocation.tabId);

      return;
    }

    for (const tabId of new Set([...grants.keys(), ...errors.keys()])) teardown(tabId);
  });

  const revoke = (tabId: number) => authority.revokeControl(tabId);

  const state = (tabId: number): ControlState => {
    const grant = grants.get(tabId);

    if (grant && grant.expires <= Date.now()) revoke(tabId);

    const current = grants.get(tabId);

    return {
      enabled: Boolean(current),
      status: current?.status ?? 'off',
      error: errors.get(tabId) ?? null,
    };
  };

  const current = async (grant: Grant, loaded = false) => {
    assert(grant);

    const authority = connections.authority(grant.entry);

    await connections.assertCurrent(grant.entry);
    assert(grant);
    authority();

    const source = await api.tabs.get(grant.entry.binding.tabId);

    assert(grant);
    authority();

    if (
      !source.url ||
      (loaded && source.pendingUrl) ||
      new URL(source.url).origin !== grant.entry.binding.sourceOrigin
    ) {
      throw new Error('The source is navigating. Inspect it once navigation finishes.');
    }

    return () => {
      assert(grant);
      authority();
    };
  };

  // `polled` is the connection as the poll that brought the command found it.
  const execute = async (
    grant: Grant,
    raw: unknown,
    polled: () => void,
  ): Promise<ExtensionControlOutput> => {
    const command = ExtensionControlCommandSchema.parse(raw);

    assert(grant);

    if (command.grantId !== grant.id) throw new Error('Command belongs to another control grant.');

    const previous = grant.dispatched.get(command.id);

    if (previous) return previous;

    if (grant.dispatched.size >= MAX_DISPATCHED)
      throw new Error('Control session limit reached. Enable control again.');

    const uncertain: ExtensionControlOutput = { type: 'error', code: 'uncertain' };

    grant.dispatched.set(command.id, uncertain);
    grant.status = 'working';
    let dispatched = false;
    const { action } = command;
    const mutating = action.type !== 'snapshot' && action.type !== 'screenshot';
    let output: ExtensionControlOutput;

    try {
      if (command.expiresAt <= Date.now()) throw new Error('Command expired.');

      polled();
      await current(grant, true);
      await connections.context(grant.entry.binding);

      const connectionAuthority = await current(grant, true);

      const authority = () => {
        connectionAuthority();

        if (command.expiresAt <= Date.now()) throw new Error('Command expired.');
      };

      authority();

      if (action.type === 'screenshot') {
        const image = await screenshots.capture(grant.entry.binding, {
          assertAuthority: authority,
        });

        authority();

        const data = await controlImage(image.image, authority);

        authority();
        output = { type: 'image', mimeType: 'image/png', data };
      } else {
        const observation = grant.observation;
        const snapshot = action.type === 'snapshot' ? crypto.randomUUID() : observation?.snapshot;

        if (!snapshot || (action.type !== 'snapshot' && !observation)) {
          output = { type: 'error', code: 'stale' };
        } else {
          authority();

          const documentId =
            observation && action.type !== 'snapshot'
              ? observation.documentId
              : await prepareDomCapture(api, grant.entry.binding.tabId);

          authority();
          dispatched = true;

          const results = await api.scripting.executeScript({
            target: { tabId: grant.entry.binding.tabId, documentIds: [documentId] },
            world: 'ISOLATED',
            func: controlDom,
            args: [
              {
                action,
                origin: grant.entry.binding.sourceOrigin,
                generation: grant.generation,
                snapshot,
                expiresAt: Math.min(command.expiresAt, grant.expires),
              },
            ],
          });

          authority();

          const result = results[0];
          const parsed = DomResultSchema.parse(result?.result);

          if (
            results.length !== 1 ||
            result?.frameId !== 0 ||
            !result.documentId ||
            (action.type !== 'snapshot' && result.documentId !== observation?.documentId)
          ) {
            throw new Error('The source document changed.');
          }

          if (action.type === 'snapshot' && parsed.outcome === 'executed') {
            grant.observation = { documentId: result.documentId, snapshot };
          } else if (mutating) {
            grant.observation = undefined;
          }

          output =
            parsed.outcome === 'executed'
              ? { type: 'text', text: parsed.text }
              : { type: 'error', code: parsed.outcome === 'unknown' ? 'uncertain' : 'stale' };
        }
      }
    } catch {
      output = { type: 'error', code: dispatched && mutating ? 'uncertain' : 'refused' };
      grant.observation = undefined;
    }

    grant.dispatched.set(
      command.id,
      output.type === 'image' ? { type: 'error', code: 'stale' } : output,
    );

    return output;
  };

  // A stalled command (executeScript held by an alert()) would outlast the lease, so the lease is
  // renewed while it runs. One renewal at a time, on a poll the broker never dispatches on.
  const renewWhileBusy = (grant: Grant, grantId: string) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stop = () => {
      clearTimeout(timer);
      controller.abort();
      grant.controller.signal.removeEventListener('abort', stop);
    };

    const schedule = () => {
      timer = setTimeout(() => {
        void backend
          .request(
            'control-poll',
            { grantId, renew: true },
            {
              pairingId: grant.entry.binding.pairingId,
              assertAuthority: () => assert(grant),
              controller,
            },
          )
          .then((response) => {
            if (controller.signal.aborted) return;

            grant.expires = Math.min(response.expiresAt, Date.now() + CONTROL_LEASE_MS);
            schedule();
          })
          // A failed renewal leaves the lease to lapse, and the next poll reports it.
          .catch(() => {});
      }, CONTROL_POLL_MS);
    };

    grant.controller.signal.addEventListener('abort', stop, { once: true });
    schedule();

    return stop;
  };

  const stopped = (grant: Grant, error: unknown) => {
    if (!grant.lease.current()) return;

    // How much lease was left tells a stalled command from an abort when this shows up.
    logFailure(
      `agent control stopped (lease ${grant.expires - Date.now()} ms left, aborted ${grant.controller.signal.aborted})`,
    )(error);
    revoke(grant.entry.binding.tabId);
    errors.set(
      grant.entry.binding.tabId,
      `Agent control stopped. Inspect the page before enabling it again. ${error instanceof Error ? error.message.slice(0, 200) : 'Unknown error'}`,
    );
  };

  // Whether the grant itself is still on, whatever happened to the tab's connection.
  const granted = (grant: Grant) => {
    try {
      assert(grant);

      return true;
    } catch {
      return false;
    }
  };

  const poll = async (grant: Grant) => {
    let connection: Awaited<ReturnType<typeof current>>;

    try {
      connection = await current(grant);
    } catch (error) {
      // A tab update as the poll starts makes the connection stale for a moment, so poll again. A
      // grant that is off or past its lease still stops, below, and a real disconnect revokes it.
      if (!granted(grant)) return stopped(grant, error);

      grant.timer = setTimeout(() => {
        void poll(grant);
      }, CONTROL_POLL_MS);

      return;
    }

    try {
      const grantId = grant.id;

      if (!grantId) throw new Error('Control registration has not finished.');

      // Any tab update makes the connection stale. That fails the command this poll brings, not
      // control itself, which a real change of connection revokes on its own.
      const response = await backend.request(
        'control-poll',
        { grantId },
        {
          pairingId: grant.entry.binding.pairingId,
          assertAuthority: () => assert(grant),
          controller: grant.controller,
        },
      );

      grant.expires = Math.min(response.expiresAt, Date.now() + CONTROL_LEASE_MS);
      assert(grant);

      if (response.command) {
        const command = response.command;
        const stopRenewing = renewWhileBusy(grant, grantId);

        try {
          const output = await execute(grant, command, connection);

          assert(grant);

          await backend
            .request(
              'control-result',
              { grantId, id: command.id, output },
              {
                pairingId: grant.entry.binding.pairingId,
                assertAuthority: () => assert(grant),
                controller: grant.controller,
              },
            )
            .catch((error: unknown) => {
              // The broker has already failed an expired command and refuses its late result.
              if (command.expiresAt > Date.now() || grant.controller.signal.aborted) throw error;
            });
          assert(grant);
        } finally {
          stopRenewing();
        }
      }

      grant.status = 'ready';
      // Chrome may suspend this worker at any time. No stored grant or wakeup restores control.
      grant.timer = setTimeout(() => {
        void poll(grant);
      }, CONTROL_POLL_MS);
    } catch (error) {
      stopped(grant, error);
    }
  };

  const set = async (tabId: number, enabled: boolean) => {
    revoke(tabId);

    if (!enabled) return;

    const lease = authority.control(tabId);
    const entry = await connections.get(tabId);

    if (!entry || !lease.current())
      throw new Error('Connect this tab again before enabling control.');

    const grant: Grant = {
      entry,
      lease,
      generation: crypto.randomUUID(),
      expires: Date.now() + CONTROL_LEASE_MS,
      status: 'connecting',
      controller: new AbortController(),
      assertPairing: backend.pairingAuthority(entry.binding.pairingId),
      dispatched: new Map(),
    };

    grants.set(tabId, grant);

    try {
      const authority = await current(grant, true);
      const source = await api.tabs.get(tabId);

      authority();

      const response = await backend.registerControl(
        entry.binding,
        {
          origin: entry.binding.origin,
          key: entry.binding.key,
          approve: true,
          page: {
            sourceOrigin: entry.binding.sourceOrigin,
            title: (source.title ?? '').slice(0, EXTENSION_LIMITS.title),
          },
        },
        authority,
      );

      grant.id = response.grantId;
      grant.revoke = response.revoke;
      authority();
      grant.expires = Math.min(response.expiresAt, Date.now() + CONTROL_LEASE_MS);
      assert(grant);
      grant.status = 'ready';
      void connections
        .badge(tabId, { control: true })
        .catch(logFailure('could not update a control badge'));
      grant.timer = setTimeout(() => {
        void poll(grant);
      }, 0);
    } catch (error) {
      if (grant.lease.current()) revoke(tabId);
      else revokeGrant(grant);

      throw error;
    }
  };

  const changed = (
    tabId: number,
    {
      url,
      pendingUrl,
      navigated = false,
    }: { url?: string; pendingUrl?: string; navigated?: boolean },
  ) => {
    const grant = grants.get(tabId);

    if (!grant) return;

    if (navigated) grant.observation = undefined;

    for (const value of [url, pendingUrl]) {
      if (!value) continue;

      try {
        if (new URL(value).origin === grant.entry.binding.sourceOrigin) continue;
      } catch {
        /* Invalid URLs also revoke the grant. */
      }

      revoke(tabId);

      return;
    }
  };

  return { set, state, revoke, changed };
};
