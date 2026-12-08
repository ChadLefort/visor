import { createHash } from 'node:crypto';

import {
  EXTENSION_LIMITS,
  EXTENSION_RECEIVER_POLICY,
  ExtensionDeliveryError,
} from '@visor/shared/browser/browser-extension';
import type {
  ExtensionAck,
  ExtensionDelivery,
  ExtensionReceiver,
} from '@visor/shared/browser/browser-extension';
import { WorkflowControlError } from '@visor/shared/responses';

const unavailable = (message: string) => new WorkflowControlError('unavailable', message);

type Receiver = ExtensionReceiver & {
  sessionId: string;
  expiresAt: number;
  shownAt: number;
  authorized: () => Promise<boolean>;
};

type Receipt = { hash: string; receiverId: string; sessionId: string; expiresAt: number };

type Pending = {
  capture: ExtensionDelivery;
  hash: string;
  receiver: Receiver;
  authorized: () => Promise<boolean>;
  promise: Promise<{ id: string; delivered: true }>;
  finish: (error?: WorkflowControlError) => void;
};

type Inbox = {
  receivers: Map<string, Receiver>;
  pending: Map<string, Pending>;
  receipts: Map<string, Receipt>;
  closed: boolean;
  now: () => number;
};

const sweep = (state: Inbox) => {
  for (const [id, receiver] of state.receivers) {
    if (receiver.expiresAt <= state.now()) state.receivers.delete(id);
  }

  for (const [id, receipt] of state.receipts) {
    if (receipt.expiresAt <= state.now()) state.receipts.delete(id);
  }
};

const receiverFor = (state: Inbox, sessionId: string, id: string) => {
  sweep(state);

  const receiver = state.receivers.get(id);

  if (state.closed || !receiver || receiver.sessionId !== sessionId) {
    throw new ExtensionDeliveryError('receiverExpired');
  }

  return receiver;
};

const check = async (state: Inbox, entry: Pending) => {
  const signedIn = await entry.receiver.authorized().catch(() => false);

  const allowed = signedIn && (await entry.authorized().catch(() => false));

  sweep(state);

  if (
    !allowed ||
    state.closed ||
    state.pending.get(entry.capture.id) !== entry ||
    state.receivers.get(entry.receiver.id) !== entry.receiver
  ) {
    entry.finish(
      unavailable('The capture permission or desktop receiver changed. Reconnect and try again.'),
    );

    return false;
  }

  return true;
};

const register = (
  state: Inbox,
  sessionId: string,
  input: ExtensionReceiver,
  authorized: () => Promise<boolean>,
) => {
  sweep(state);

  if (state.closed) throw unavailable('Visor is shutting down.');

  const previous = state.receivers.get(input.id);

  if (previous && previous.sessionId !== sessionId) {
    throw unavailable('That desktop receiver belongs to another session.');
  }

  if (!previous && state.receivers.size >= EXTENSION_LIMITS.receivers) {
    throw unavailable('Too many Visor desktop windows are registered.');
  }

  if (previous) {
    if (previous.key !== input.key) previous.shownAt = state.now();

    previous.expiresAt = state.now() + EXTENSION_RECEIVER_POLICY.leaseMs;
    previous.key = input.key;
    previous.authorized = authorized;
  } else {
    state.receivers.set(input.id, {
      ...input,
      sessionId,
      expiresAt: state.now() + EXTENSION_RECEIVER_POLICY.leaseMs,
      shownAt: state.now(),
      authorized,
    });
  }
};

const poll = async (state: Inbox, sessionId: string, receiverId: string) => {
  const receiver = receiverFor(state, sessionId, receiverId);

  receiver.expiresAt = state.now() + EXTENSION_RECEIVER_POLICY.leaseMs;

  const captures = await Promise.all(
    [...state.pending.values()]
      .filter((entry) => entry.receiver === receiver)
      .map(async (entry) => ((await check(state, entry)) ? entry.capture : null)),
  );

  receiverFor(state, sessionId, receiverId);

  return { captures: captures.filter((capture) => capture !== null) };
};

const acknowledged = (state: Inbox, sessionId: string, ack: ExtensionAck) => {
  const receipt = state.receipts.get(ack.id);

  return receipt?.sessionId === sessionId && receipt.receiverId === ack.receiverId;
};

const acknowledge = async (state: Inbox, sessionId: string, ack: ExtensionAck) => {
  const receiver = receiverFor(state, sessionId, ack.receiverId);
  const entry = state.pending.get(ack.id);

  if (acknowledged(state, sessionId, ack)) return;

  if (!entry || entry.receiver !== receiver) {
    throw unavailable('That capture is no longer waiting for this desktop window.');
  }

  if (!(await check(state, entry))) {
    if (acknowledged(state, sessionId, ack)) return;

    throw unavailable('The capture permission changed.');
  }

  entry.finish(
    ack.error
      ? ack.error === 'full'
        ? new ExtensionDeliveryError('full')
        : ack.error === 'closed'
          ? new ExtensionDeliveryError('receiverClosed')
          : unavailable('The desktop could not accept this capture.')
      : undefined,
  );
};

const enqueue = (
  state: Inbox,
  capture: ExtensionDelivery,
  hash: string,
  receiver: Receiver,
  authorized: () => Promise<boolean>,
  signal?: AbortSignal,
) => {
  const {
    promise,
    resolve: succeed,
    reject: fail,
  } = Promise.withResolvers<{ id: string; delivered: true }>();

  const abort = () => entry.finish(unavailable('The capture was cancelled.'));

  const timer = setTimeout(
    () => entry.finish(new ExtensionDeliveryError('timeout')),
    EXTENSION_RECEIVER_POLICY.leaseMs,
  );

  const entry: Pending = {
    capture,
    hash,
    receiver,
    authorized,
    promise,
    finish: (error) => {
      if (state.pending.get(capture.id) !== entry) return;

      state.pending.delete(capture.id);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);

      if (error) fail(error);
      else {
        state.receipts.set(capture.id, {
          hash,
          receiverId: receiver.id,
          sessionId: receiver.sessionId,
          expiresAt: state.now() + EXTENSION_RECEIVER_POLICY.receiptMs,
        });
        succeed({ id: capture.id, delivered: true });
      }
    },
  };

  timer.unref?.();
  state.pending.set(capture.id, entry);
  signal?.addEventListener('abort', abort, { once: true });

  return promise;
};

const receiverShowing = (state: Inbox, key: string) => {
  const receivers = [...state.receivers.values()];

  const showing = receivers
    .filter((receiver) => receiver.key === key)
    .toSorted((a, b) => b.shownAt - a.shownAt)[0];

  return showing ?? (receivers.length === 1 ? receivers[0] : undefined);
};

const deliver = async (
  state: Inbox,
  capture: ExtensionDelivery,
  authorized: () => Promise<boolean>,
  signal?: AbortSignal,
) => {
  if (signal?.aborted || !(await authorized())) {
    throw unavailable('The capture permission changed.');
  }

  sweep(state);

  const hash = createHash('sha256').update(JSON.stringify(capture)).digest('hex');
  const receipt = state.receipts.get(capture.id);
  const previous = state.pending.get(capture.id);

  if ((receipt && receipt.hash !== hash) || (previous && previous.hash !== hash)) {
    throw new WorkflowControlError(
      'stale',
      'A capture ID cannot be reused with different content or a different destination.',
    );
  }

  if (receipt) return { id: capture.id, delivered: true as const };

  if (previous) return previous.promise;

  const receiver = receiverShowing(state, capture.key);

  if (state.closed || !receiver) throw new ExtensionDeliveryError('receiverMissing');

  if (
    state.pending.size >= EXTENSION_LIMITS.pendingCaptures ||
    state.receipts.size + state.pending.size >= EXTENSION_RECEIVER_POLICY.receipts
  ) {
    throw unavailable('Too many captures are waiting. Try again shortly.');
  }

  if (signal?.aborted) throw unavailable('The capture was cancelled.');

  return enqueue(state, capture, hash, receiver, authorized, signal);
};

export const createExtensionInbox = (now = Date.now) => {
  const state: Inbox = {
    receivers: new Map(),
    pending: new Map(),
    receipts: new Map(),
    closed: false,
    now,
  };

  return {
    register: register.bind(null, state),
    poll: poll.bind(null, state),
    acknowledge: acknowledge.bind(null, state),
    deliver: deliver.bind(null, state),
    unregister: (sessionId: string, id: string) => {
      if (state.receivers.get(id)?.sessionId !== sessionId) return;

      state.receivers.delete(id);

      for (const entry of state.pending.values()) {
        if (entry.receiver.id === id) entry.finish(new ExtensionDeliveryError('receiverClosed'));
      }
    },
    close: () => {
      state.closed = true;
      state.receivers.clear();

      for (const entry of state.pending.values()) {
        entry.finish(unavailable('Visor is shutting down.'));
      }

      state.receipts.clear();
    },
  };
};
