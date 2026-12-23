import { defineDoc } from '@earendil-works/pi-durable';
import type { Tx } from '@earendil-works/pi-durable';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { EXEC_KEEP_MS } from '~/server/orchestration/linked-runs';
import type {
  LinkedRunExecRequest,
  LinkedRunLook,
  LinkedRunRequest,
} from '~/server/orchestration/linked-runs';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { OwnersMessage } from '~/server/workflow/owners-word';

export type Caller = { url: string; name: string };

export type StartRun = Extract<LinkedRunRequest, { action: 'start' }>;

export type StartExec = Extract<LinkedRunExecRequest, { action: 'start' }>;

export type KeptMessage = { id: string; message: string; word?: OwnersMessage };

type Unsaid = { id: string; note: string; seen?: string };

type Work = { kind: 'run'; request: StartRun } | { kind: 'exec'; request: StartExec };

export type Owed = { action: 'stop' | 'release'; attempt?: string; remove?: true };

export type Passed = Work & {
  vm: string;
  caller: Caller;
  at: number;
  state: 'kept' | 'sending' | 'sent' | 'stopped' | 'failed';
  note?: string;
  reached?: true;
  owed?: Owed;
  stuck?: true;
  unsent?: string;
  unsaid?: Unsaid;
  unheard?: string[];
  last?: Pick<LinkedRunLook, 'state' | 'waiting' | 'question' | 'stage' | 'mark'>;
  open?: true;
  task?: string;
  messages: KeptMessage[];
};

export type PassedRun = Extract<Passed, { kind: 'run' }>;

type PassedRecord = { passed: Record<string, Passed>; calledOff?: Record<string, number> };

const PassedDoc = defineDoc<PassedRecord>({
  kind: 'durable.vm-passed',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ passed: {} }),
});

const DROPPED_MS = 24 * 60 * 60_000;
const CALLED_OFF_MS = 24 * 60 * 60_000;

const tryOf = (id: string, attempt?: string) => (attempt ? `${id} ${attempt}` : id);

export const attemptOf = (work: Work) => (work.kind === 'run' ? work.request.attempt : undefined);

const callOffIn = (doc: PassedRecord, id: string, attempt?: string) => {
  const now = Date.now();

  doc.calledOff = {
    ...Object.fromEntries(
      Object.entries(doc.calledOff ?? {}).filter(([, at]) => now - at <= CALLED_OFF_MS),
    ),
    [tryOf(id, attempt)]: now,
  };
};

const forgetIn = (doc: PassedRecord, id: string) => {
  const attempt = doc.passed[id] && attemptOf(doc.passed[id]);

  if (attempt) callOffIn(doc, id, attempt);

  delete doc.passed[id];
};

export const isDropped = ({ state }: Passed) => state === 'stopped' || state === 'failed';

const isOver = (passed: Passed, now: number) => {
  if (passed.owed) return false;

  const age = now - passed.at;

  return passed.kind === 'exec'
    ? age > passed.request.minutes * 60_000 + EXEC_KEEP_MS
    : isDropped(passed) && age > DROPPED_MS;
};

export const isSameOwed = (one: Owed | undefined, other: Owed) =>
  one?.action === other.action && one.attempt === other.attempt && one.remove === other.remove;

export const waitsToGo = ({ state, messages }: Passed) =>
  state === 'kept' || state === 'sending' || (state === 'sent' && messages.length > 0);

export const hasWork = (passed: Passed) => Boolean(passed.owed) || waitsToGo(passed);

export type Ended = { was?: Passed['state']; owed?: Owed };

const endIn = (doc: PassedRecord, id: string, action: Owed['action'], remove: boolean): Ended => {
  const current = doc.passed[id];

  if (!current) return {};

  const was = current.state;
  const isThere = was === 'sending' || was === 'sent' || current.reached;
  const owes = current.owed || (isThere && !(action === 'stop' && isDropped(current)));
  const attempt = isThere ? attemptOf(current) : current.owed?.attempt;
  const releases = action === 'release' || current.owed?.action === 'release';
  const removes = remove || current.owed?.remove;

  const owed: Owed | undefined = owes
    ? {
        action: releases ? 'release' : 'stop',
        ...(attempt ? { attempt } : {}),
        ...(removes ? { remove: true } : {}),
      }
    : undefined;

  current.messages = [];

  if (action === 'release' || was === 'kept' || was === 'sending') current.state = 'stopped';

  if (owed) current.owed = owed;
  else if (action === 'release') forgetIn(doc, id);

  return { was, ...(owed ? { owed: { ...owed } } : {}) };
};

export const createPassedStore = ({ harness, root, context }: FeatureContext) => {
  const all = async () => (await harness().snapshot(PassedDoc, root().id, context))?.passed ?? {};

  const commit = <T>(change: (passed: Record<string, Passed>, tx: Tx) => Promise<T> | T) =>
    root().commit(async (tx) => change((await tx.doc(PassedDoc, root().id)).passed, tx), context);

  return {
    all,
    read: async (id: string) => (await all())[id],
    commit,
    callOff: (id: string, attempt?: string) =>
      root().commit(async (tx) => {
        const doc = await tx.doc(PassedDoc, root().id);
        const current = doc.passed[id];

        if (current && attemptOf(current) === attempt) return false;

        callOffIn(doc, id, attempt);

        return true;
      }, context),
    isCalledOff: async (tx: Tx, id: string, attempt?: string) =>
      (await tx.doc(PassedDoc, root().id)).calledOff?.[tryOf(id, attempt)] !== undefined,
    inTx: async (tx: Tx) => (await tx.doc(PassedDoc, root().id)).passed,
    change: (id: string, change: (current: Passed) => void) =>
      commit((passed) => {
        const current = passed[id];

        if (current) change(current);
      }),
    end: (id: string, action: Owed['action'], remove = false) =>
      root().commit(
        async (tx) => endIn(await tx.doc(PassedDoc, root().id), id, action, remove),
        context,
      ),
    settleOwed: (id: string, owed: Owed) =>
      root().commit(async (tx) => {
        const doc = await tx.doc(PassedDoc, root().id);
        const current = doc.passed[id];

        if (!current || !isSameOwed(current.owed, owed)) return;

        if (owed.action === 'release' && current.state === 'stopped') forgetIn(doc, id);
        else delete current.owed;
      }, context),
    prune: async () => {
      const now = Date.now();

      if (!Object.values(await all()).some((each) => isOver(each, now))) return;

      await commit((passed) => {
        for (const [id, each] of Object.entries(passed)) if (isOver(each, now)) delete passed[id];
      });
    },
  };
};

export type PassedStore = ReturnType<typeof createPassedStore>;
