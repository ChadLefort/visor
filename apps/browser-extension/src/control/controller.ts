import { EXTENSION_LIMITS, hasCaptureOrigin } from '@visor/shared/browser/browser-extension';
import {
  CONTROL_LEASE_MS,
  CONTROL_POLL_MS,
  CONTROL_TEXT_LIMIT,
  EXTENSION_CONTROL_REFUSALS,
  ExtensionControlCommandSchema,
} from '@visor/shared/browser/browser-extension-control';
import type {
  ExtensionControlCommand,
  ExtensionControlOutput,
} from '@visor/shared/browser/browser-extension-control';
import * as z from 'zod/mini';

import { prepareDomCapture, topFrameResult } from '../capture/dom';
import type { createCapture } from '../capture/screenshot';
import type { Authority, Lease } from '../connection/authority';
import type { Backend } from '../connection/backend';
import { ConnectionChanged } from '../connection/bindings';
import type { ConnectionEntry, createConnections } from '../connection/bindings';
import { logFailure } from '../log';
import { shownMessage } from '../protocol';
import type { ControlState } from '../protocol';
import { clearControlObservation, controlDom } from './dom';
import type { DomRequest, DomResult } from './dom';
import { controlImage } from './image';

const DomResultSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('executed'),
    text: z.string().check(z.maxLength(CONTROL_TEXT_LIMIT)),
  }),
  z.strictObject({
    outcome: z.literal('refused'),
    reason: z.enum(EXTENSION_CONTROL_REFUSALS),
  }),
  z.strictObject({ outcome: z.literal('unknown') }),
]) satisfies z.ZodMiniType<DomResult>;

const MAX_DISPATCHED = 256;
const RETRY_MS = 200;
const LAST_START_MS = 1500;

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
  page?: { documentId: string; name: string };
  pages: number;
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

    if (!grant.lease.current() || grant.controller.signal.aborted || grant.expires <= Date.now()) {
      throw new Error('Agent control is off. Enable it again in the popup.');
    }
  };

  const granted = (grant: Grant) => {
    try {
      assert(grant);

      return true;
    } catch {
      return false;
    }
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

    const page = grant.page;

    void connections.badge(tabId).catch(logFailure('could not update a control badge'));
    grant.controller.abort();
    clearTimeout(grant.timer);
    grant.page = undefined;

    if (page) {
      void api.scripting
        .executeScript({
          target: { tabId, documentIds: [page.documentId] },
          world: 'ISOLATED',
          func: clearControlObservation,
        })
        .catch(() => {});
    }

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
      !hasCaptureOrigin(source.url, grant.entry.binding.sourceOrigin)
    ) {
      throw new ConnectionChanged('The source is navigating.');
    }

    return () => {
      assert(grant);
      authority();
    };
  };

  const answered = (parsed: DomResult): ExtensionControlOutput => {
    if (parsed.outcome === 'executed') return { type: 'text', text: parsed.text };

    return { type: 'error', code: parsed.outcome === 'refused' ? parsed.reason : 'uncertain' };
  };

  const inPage = async (
    grant: Grant,
    { action, expiresAt }: { action: DomRequest['action']; expiresAt: number },
    authority: () => void,
    dispatching: () => void,
  ) => {
    const { tabId, sourceOrigin } = grant.entry.binding;
    const documentId = await prepareDomCapture(api, tabId);

    authority();

    if (grant.page?.documentId !== documentId) {
      if ('node' in action) return { type: 'error', code: 'stale' } as const;

      grant.page = { documentId, name: `p${++grant.pages}` };
    }

    dispatching();

    const results = await api.scripting.executeScript({
      target: { tabId, documentIds: [documentId] },
      world: 'ISOLATED',
      func: controlDom,
      args: [
        {
          action,
          origin: sourceOrigin,
          generation: grant.generation,
          page: grant.page.name,
          expiresAt: Math.min(expiresAt, grant.expires),
        },
      ],
    });

    if (action.type === 'snapshot') authority();
    else assert(grant);

    return answered(DomResultSchema.parse(topFrameResult(results, documentId).result));
  };

  const screenshot = async (
    grant: Grant,
    authority: () => void,
  ): Promise<ExtensionControlOutput> => {
    const { image } = await screenshots.capture(grant.entry.binding, {
      assertAuthority: authority,
    });

    authority();

    const data = await controlImage(image, authority);

    authority();

    return { type: 'image', mimeType: 'image/png', data };
  };

  const run = async (
    grant: Grant,
    { action, expiresAt }: ExtensionControlCommand,
  ): Promise<ExtensionControlOutput> => {
    const mutating = action.type !== 'snapshot' && action.type !== 'screenshot';
    let dispatched = false;

    for (;;) {
      try {
        if (expiresAt <= Date.now()) throw new Error('Command expired.');

        await current(grant, true);
        await connections.context(grant.entry.binding);

        const connection = await current(grant, true);

        const authority = () => {
          connection();

          if (expiresAt <= Date.now()) throw new Error('Command expired.');
        };

        if (action.type === 'screenshot') return await screenshot(grant, authority);

        return await inPage(grant, { action, expiresAt }, authority, () => {
          dispatched = mutating;
        });
      } catch (error) {
        if (dispatched) return { type: 'error', code: 'uncertain' };

        const again =
          error instanceof ConnectionChanged &&
          granted(grant) &&
          expiresAt - Date.now() > LAST_START_MS;

        if (!again) return { type: 'error', code: 'refused' };

        await new Promise((resolve) => {
          setTimeout(resolve, RETRY_MS);
        });
      }
    }
  };

  const execute = async (grant: Grant, raw: unknown): Promise<ExtensionControlOutput> => {
    const command = ExtensionControlCommandSchema.parse(raw);

    assert(grant);

    if (command.grantId !== grant.id) throw new Error('Command belongs to another control grant.');

    const previous = grant.dispatched.get(command.id);

    if (previous) return previous;

    if (grant.dispatched.size >= MAX_DISPATCHED) {
      throw new Error('Control session limit reached. Enable control again.');
    }

    grant.dispatched.set(command.id, { type: 'error', code: 'uncertain' });
    grant.status = 'working';

    const output = await run(grant, command);

    grant.dispatched.set(
      command.id,
      output.type === 'image' ? { type: 'error', code: 'refused' } : output,
    );

    return output;
  };

  const requestOptions = (grant: Grant, controller = grant.controller) => ({
    pairingId: grant.entry.binding.pairingId,
    assertAuthority: () => assert(grant),
    controller,
  });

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
          .request('control-poll', { grantId, renew: true }, requestOptions(grant, controller))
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

    logFailure(
      `agent control stopped (lease ${grant.expires - Date.now()} ms left, aborted ${grant.controller.signal.aborted})`,
    )(error);
    revoke(grant.entry.binding.tabId);
    errors.set(
      grant.entry.binding.tabId,
      shownMessage(
        `Agent control stopped. Inspect the page before enabling it again. ${error instanceof Error ? error.message : 'Unknown error'}`,
      ),
    );
  };

  const poll = async (grant: Grant) => {
    try {
      await current(grant);
    } catch (error) {
      // A tab update as the poll starts makes the connection stale for a moment, so poll again. A
      // grant that is off or past its lease still stops, below, and a real disconnect revokes it.
      if (!granted(grant)) return stopped(grant, error);

      pollAfter(grant, RETRY_MS);

      return;
    }

    try {
      const grantId = grant.id;

      if (!grantId) throw new Error('Control registration has not finished.');

      const asked = Date.now();
      const response = await backend.request('control-poll', { grantId }, requestOptions(grant));

      grant.expires = Math.min(response.expiresAt, Date.now() + CONTROL_LEASE_MS);
      assert(grant);

      const command = response.command;
      const isNew = command !== null && !grant.dispatched.has(command.id);

      if (command) {
        const stopRenewing = renewWhileBusy(grant, grantId);

        try {
          const output = await execute(grant, command);

          assert(grant);

          await backend
            .request('control-result', { grantId, id: command.id, output }, requestOptions(grant))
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
      // oxlint-disable-next-line visor/comments -- an older Visor answers an idle poll at once
      pollAfter(grant, isNew ? 0 : Math.max(0, asked + CONTROL_POLL_MS - Date.now()));
    } catch (error) {
      stopped(grant, error);
    }
  };

  const pollAfter = (grant: Grant, ms: number) => {
    grant.timer = setTimeout(() => {
      void poll(grant);
    }, ms);
  };

  const register = async (tabId: number, grant: Grant) => {
    try {
      const { entry } = grant;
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
      pollAfter(grant, 0);
    } catch (error) {
      if (grant.lease.current()) revoke(tabId);
      else revokeGrant(grant);

      throw error;
    }
  };

  const set = async (tabId: number, enabled: boolean) => {
    revoke(tabId);

    if (!enabled) return;

    const lease = authority.control(tabId);
    const entry = await connections.get(tabId);

    if (!entry || !lease.current()) {
      throw new Error('Connect this tab again before enabling control.');
    }

    const grant: Grant = {
      entry,
      lease,
      generation: crypto.randomUUID(),
      expires: Date.now() + CONTROL_LEASE_MS,
      status: 'connecting',
      controller: new AbortController(),
      assertPairing: backend.pairingAuthority(entry.binding.pairingId),
      pages: 0,
      dispatched: new Map(),
    };

    grants.set(tabId, grant);
    await register(tabId, grant);
  };

  const changed = (tabId: number, { url, pendingUrl }: { url?: string; pendingUrl?: string }) => {
    const grant = grants.get(tabId);

    if (!grant) return;

    if (
      [url, pendingUrl].some(
        (value) => value && !hasCaptureOrigin(value, grant.entry.binding.sourceOrigin),
      )
    ) {
      revoke(tabId);
    }
  };

  return { set, state, revoke, changed };
};
