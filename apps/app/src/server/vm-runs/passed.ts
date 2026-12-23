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

export type Passed = Work & {
  vm: string;
  caller: Caller;
  at: number;
  state: 'kept' | 'sending' | 'sent' | 'stopped' | 'failed';
  note?: string;
  unsent?: string;
  unsaid?: Unsaid;
  unheard?: string[];
  last?: Pick<LinkedRunLook, 'state' | 'waiting' | 'question' | 'stage' | 'mark'>;
  open?: true;
  task?: string;
  messages: KeptMessage[];
};

export type PassedRun = Extract<Passed, { kind: 'run' }>;

export type PassedExec = Extract<Passed, { kind: 'exec' }>;

const PassedDoc = defineDoc<{
  passed: Record<string, Passed>;
  calledOff?: Record<string, number>;
}>({
  kind: 'durable.vm-passed',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ passed: {} }),
});

const CALLED_OFF_MS = 24 * 60 * 60_000;

const tryOf = (id: string, attempt?: string) => (attempt ? `${id} ${attempt}` : id);

export const attemptOf = (work: Work) => (work.kind === 'run' ? work.request.attempt : undefined);

const isOver = ({ kind, request, at }: Passed, now: number) =>
  kind === 'exec' && now - at > request.minutes * 60_000 + EXEC_KEEP_MS;

export const waitsToGo = ({ state, messages }: Passed) =>
  state === 'kept' || state === 'sending' || (state === 'sent' && messages.length > 0);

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

        const now = Date.now();

        doc.calledOff = {
          ...Object.fromEntries(
            Object.entries(doc.calledOff ?? {}).filter(([, at]) => now - at <= CALLED_OFF_MS),
          ),
          [tryOf(id, attempt)]: now,
        };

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
    forget: (id: string) =>
      commit((passed) => {
        delete passed[id];
      }),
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
