import { randomUUID } from 'node:crypto';

import type { Conversation, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { vmAt } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';
import { THIS_INSTANCE } from '@visor/shared/workflow/orchestration';

import { hasUncommittedChanges } from '~/server/git/status';
import { requireVmModel } from '~/server/vm-visors/require-model';
import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { noteRuns, runCopy, runKey, SplitDoc } from './documents';
import type { StoredRun } from './documents';
import { cantCloneWords, vmHoldsAnother } from './instance-refusal';
import { lineIds } from './lines';
import { LinkedRepositoryReplySchema, PENDING_MARK } from './linked-runs';
import { fetchAndLand } from './remote-landing';
import type { LandingDependencies } from './remote-landing';
import { askRemote, isRemote, placedOn, startRemote } from './remote-runs';
import { moveLine } from './run-report';
import type { MoveOutcome, RunLook } from './run-report';
import { dropMove, findRun, sendToRun, stopHere, stopReplacement } from './runs';
import { admitHere, modelOf, orchestratorOf, ownersWordIn, watchInput } from './split';
import type { RunWatchInput, SplitDependencies } from './split';

const logger = getLogger(['visor', 'orchestration', 'move']);

export type MoveDependencies = SplitDependencies & {
  moveWaitMs?: number;
  self: () => { url: string; name: string };
  landing: LandingDependencies;
};

const refuse = (message: string) => new RequestError('invalid-request', message);

const storedRun = async (tx: Tx, conversation: Conversation, key: string) =>
  (await tx.doc(SplitDoc, conversation.id)).runs.find((each) => each.key === key);

const targetOf = (dependencies: MoveDependencies, instance: string) => {
  const self = dependencies.self();

  if ([self.url, self.name, THIS_INSTANCE].includes(instance)) return { ...self, here: true };

  const { url, name } = dependencies.peers.named(instance);

  return { url, name, here: false };
};

const checkTarget = async (
  dependencies: MoveDependencies,
  url: string,
  name: string,
  repository: string,
) => {
  const reply = await dependencies.peers.repository(url, repository).catch((error: unknown) => {
    if (error instanceof RequestError && error.code === 'invalid-request') {
      throw refuse(vmAt(url) ? error.message : `${name} needs updating before it can take a run.`);
    }

    throw refuse(`${name} didn't answer, so the run stays where it is.`);
  });

  const answer = LinkedRepositoryReplySchema.safeParse(reply);

  if (!answer.success) throw refuse(`${name} needs updating before it can take a run.`);

  if (!answer.data.has && !answer.data.canClone) {
    throw refuse(
      vmAt(url)
        ? vmHoldsAnother(name, repository)
        : `${cantCloneWords(name, repository)}, so the run stays where it is.`,
    );
  }
};

const refuseMoving = (run: StoredRun) => {
  if (run.move && !run.move.done) {
    throw refuse(
      `"${run.title}" is already moving to ${run.move.name}. Wait for that to finish, or stop the run to call the move off.`,
    );
  }
};

type SplitRuns = { runs: StoredRun[]; used: string[] };

const recordMove = (split: SplitRuns, key: string, move: NonNullable<StoredRun['move']>) => {
  const stored = split.runs.find((each) => each.key === key);

  if (!stored) return;

  // Checked again here, so two moves asked at once can't both begin.
  refuseMoving(stored);

  stored.move = move;
  split.used.push(move.line);
};

const forgetMove = (split: SplitRuns, key: string, line: string) => {
  const stored = split.runs.find((each) => each.key === key);

  if (stored?.move?.line === line) delete stored.move;

  split.used = split.used.filter((each) => each !== line);
};

const WRAP_UP = (to: string, token: string) =>
  `The owner is moving your part to ${to}, where a new run carries it on. Stop where you are: commit everything on your branch, then say where you got to: what is done, what is left, and anything you decided or ruled out. Don't start anything new.\n\n${moveLine(token)}`;

export const moveRun = async (
  dependencies: MoveDependencies,
  key: string,
  name: string,
  instance: string,
  note?: string,
) => {
  const { conversation, item, split } = await orchestratorOf(dependencies, key);
  const run = findRun(split?.runs ?? [], name);

  if (!run) throw refuse(`This conversation has no run called ${name}.`);

  if (run.state !== 'working' && run.state !== 'waiting') {
    throw refuse(`"${run.title}" isn't working or waiting, so there's nothing to move.`);
  }

  refuseMoving(run);

  const target = targetOf(dependencies, instance);
  const current = run.instance?.url ?? dependencies.self().url;

  if (target.url === current) throw refuse(`"${run.title}" already runs on ${target.name}.`);

  const project = run.project ?? item.sourceRepo;
  const repository = project && (await dependencies.peers.identity(project));

  if (vmAt(target.url)) requireVmModel(run.model);

  if (!target.here) await checkTarget(dependencies, target.url, target.name, repository ?? '');

  const [line = `${run.line}-moved`] = lineIds([`${run.line}-moved`], split?.used ?? []);
  // Names the wrap-up message, so no other message can finish the move or hold it up.
  const token = randomUUID();

  const move = { url: target.url, name: target.name, line, token, ...(note ? { note } : {}) };

  await conversation.commit(
    async (tx) => recordMove(await tx.doc(SplitDoc, conversation.id), run.key, move),
    dependencies.context,
  );

  const to = run.instance && vmAt(run.instance.url) ? 'another place' : target.name;

  await sendToRun(dependencies, key, conversation, run, WRAP_UP(to, token)).catch(
    async (error: unknown) => {
      await conversation.commit(
        async (tx) => forgetMove(await tx.doc(SplitDoc, conversation.id), run.key, line),
        dependencies.context,
      );

      throw error;
    },
  );
};

const dirty = async (dependencies: MoveDependencies, run: StoredRun, look: RunLook) => {
  if (isRemote(run)) return Boolean(look.dirty);

  const conversation = await dependencies.engine().conversationFor(run.key);

  const workspace = (
    await dependencies.harness().snapshot(ItemDoc, conversation.id, dependencies.context)
  )?.item?.workspace;

  return Boolean(workspace && (await hasUncommittedChanges(workspace)));
};

const BRIEF_LIMIT = 8000;

const briefOf = (run: StoredRun, look: RunLook, branch: string | undefined, note?: string) => {
  const tail = [
    `### Where the last run of this part got to\n\n${look.answer ?? 'It said nothing about it.'}`,
    branch ? undefined : 'It committed nothing, so start the part afresh.',
    note,
  ]
    .filter(Boolean)
    .join('\n\n');

  const room = Math.max(BRIEF_LIMIT - tail.length - 2, 200);

  return `${(run.brief ?? run.title).slice(0, room)}\n\n${tail}`.slice(0, BRIEF_LIMIT);
};

const movedRun = (item: StoredItem, run: StoredRun, look: RunLook, branch?: string): StoredRun => {
  const line = run.move?.line ?? `${run.line}-moved`;

  return {
    key: runKey(item.key, line, Boolean(run.chat)),
    line,
    title: run.title,
    brief: briefOf(run, look, branch, run.move?.note),
    state: 'working',
    ...(run.project ? { project: run.project } : {}),
    ...(run.workflow ? { workflow: run.workflow } : {}),
    ...(run.stopsAfter ? { stopsAfter: run.stopsAfter } : {}),
    ...(run.model ? { model: { ...run.model } } : {}),
    ...(run.chat ? { chat: true as const } : {}),
    ...(run.stem ? { stem: run.stem } : {}),
    attempt: randomUUID(),
  };
};

const keep = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  reason: string,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestratorOf(dependencies, key);

  await dropMove(dependencies, conversation, key, run.key, (stored) => {
    stored.note = reason;
  });

  return { kept: reason };
};

// Words Visor wrote pass on; anything else, like a file error, becomes plain text.
const reasonOf = (error: unknown, run: StoredRun) => {
  logger.warning('Run {run} could not move: {error}', { run: run.key, error });

  return error instanceof RequestError ? error.message : 'something went wrong on this instance.';
};

// The branch that carries the run's work on: here already for a run here, brought home first from
// another instance, since every move goes through this one.
const carriedBranch = async (
  dependencies: MoveDependencies,
  input: RunWatchInput,
  item: StoredItem,
  run: StoredRun,
  look: RunLook,
) => {
  const repository = run.project ?? item.sourceRepo;

  // A run that handed back has its branch here already, landed under this instance's name for it.
  if (!look.branch || !repository || !isRemote(run) || look.landed) return { branch: look.branch };

  const landed = await fetchAndLand(dependencies.landing, {
    input,
    item,
    run,
    repository,
    branch: look.branch,
  }).catch((error: unknown) => ({
    refused: `its branch didn't come here: ${reasonOf(error, run)}`,
  }));

  if ('empty' in landed) return { branch: undefined };

  return 'landed' in landed ? { branch: landed.landed } : { refused: landed.refused };
};

const stopOld = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  state: 'moved' | 'stopped',
) => {
  if (isRemote(run)) {
    const answer = await askRemote(dependencies.peers, key, run, { action: 'stop' });

    if (answer.kind !== 'answered') {
      logger.warning('After its move, run {run} was not stopped where it ran: {reason}', {
        run: run.key,
        reason: answer.reason,
      });
    }

    return;
  }

  await stopHere(dependencies, run.key, state).catch((error: unknown) => {
    logger.warning('After its move, run {run} could not be stopped here: {error}', {
      run: run.key,
      error,
    });
  });
};

const completeMove = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  next: StoredRun,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestratorOf(dependencies, key);
  let recorded = false;

  await conversation.commit(async (tx) => {
    const current = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);
    const stored = split.runs.find((each) => each.key === run.key);

    if (!stored?.move || stored.move.done) return;

    recorded = true;
    stored.state = 'moved';
    stored.movedTo = { url: stored.move.url, name: stored.move.name };
    stored.move.done = true;
    delete stored.move.next;
    delete stored.waiting;
    delete stored.note;

    const started = { ...runCopy(next), started: true as const };
    const watcher = await dependencies.watch(tx, undefined, watchInput(current, started));

    split.runs.push(watcher ? { ...started, watcher } : started);
    noteRuns(current, split.runs);
  }, dependencies.context);

  // Called off while it started: it stops again, now that it is there to stop.
  if (!recorded) {
    await stopReplacement(dependencies, key, next);

    return { kept: 'The move was called off.' };
  }

  await stopOld(dependencies, key, run, 'moved');

  return 'moved';
};

const abandonMove = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  reason: string,
): Promise<MoveOutcome> => {
  const branch = run.move?.branch;
  const kept = `It wasn't moved: ${reason}${branch ? ` Its work is on ${branch}.` : ''} Write to it to carry on here.`;

  await keep(dependencies, key, run, kept);
  await stopOld(dependencies, key, run, 'stopped');

  return { kept, stopped: true };
};

// Notes the branch the move carries and the run taking its place, before that one is asked to
// start, so the instance it goes to can fetch the branch however soon it asks. False when the
// move was called off meanwhile.
const noteMove = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  change: { branch?: string; next: StoredRun },
) => {
  const { conversation } = await orchestratorOf(dependencies, key);
  let noted = false;

  await conversation.commit(async (tx) => {
    const stored = await storedRun(tx, conversation, run.key);

    if (!stored?.move || stored.move.done) return;

    noted = true;

    if (change.branch) stored.move.branch = change.branch;

    stored.move.next = runCopy(change.next);
  }, dependencies.context);

  return noted;
};

const WAIT_MS = 10 * 60_000;

const waitForNext = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  next: StoredRun & { instance: NonNullable<StoredRun['instance']> },
  silent: boolean,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestratorOf(dependencies, key);
  const now = Date.now();
  const waiting = `Waiting for ${next.instance.name} to take it. Stop the run to call the move off.`;
  let state = 'gone' as 'waiting' | 'gone' | 'silent';

  await conversation.commit(async (tx) => {
    const stored = await storedRun(tx, conversation, run.key);

    if (!stored?.move || stored.move.done) return;

    const since = silent ? (stored.move.silentSince ?? now) : undefined;

    state =
      since !== undefined && now - since >= (dependencies.moveWaitMs ?? WAIT_MS)
        ? 'silent'
        : 'waiting';

    if (since === undefined) delete stored.move.silentSince;
    else stored.move.silentSince = since;

    stored.note = waiting;
  }, dependencies.context);

  if (state === 'waiting') return 'waiting';

  if (state === 'silent') {
    return keep(
      dependencies,
      key,
      run,
      `${next.instance.name} didn't answer for 10 minutes, so it wasn't moved.`,
    );
  }

  await stopReplacement(dependencies, key, next);

  return { kept: 'The move was called off.' };
};

// Asks the new run to start where it goes, and says how it stands: under way, still getting ready
// or not answering, which the next look asks again, or refused. A start is the same request each
// time, so asking again never starts a second run.
const startNext = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun & { move: NonNullable<StoredRun['move']> },
  next: StoredRun,
): Promise<MoveOutcome> => {
  const { conversation, item } = await orchestratorOf(dependencies, key);
  const { move } = run;

  if (!isRemote(next)) {
    await admitHere(dependencies, conversation, item, next, move.branch);

    return completeMove(dependencies, key, run, next);
  }

  const answer = await startRemote(dependencies.peers, item, next, {
    model: await modelOf(dependencies, conversation, next),
    word: await ownersWordIn(dependencies, conversation),
    carry: move.branch ? { branch: move.branch, from: run.key } : undefined,
  });

  if (answer.kind === 'refused') return abandonMove(dependencies, key, run, answer.reason);

  if (answer.kind === 'away' || answer.look?.mark.startsWith(PENDING_MARK)) {
    return waitForNext(dependencies, key, run, next, answer.kind === 'away');
  }

  if (answer.look?.state === 'failed' || answer.look?.state === 'stopped') {
    return abandonMove(dependencies, key, run, answer.look.note ?? 'it was called off.');
  }

  return completeMove(dependencies, key, run, {
    ...next,
    instance: placedOn(next.instance, answer),
  });
};

export const finishMove = (
  dependencies: MoveDependencies,
  input: RunWatchInput,
  run: StoredRun,
  look: RunLook,
): Promise<MoveOutcome> =>
  // Whatever goes wrong ends the move and stops any new run it started, so nothing is left
  // waiting on a move nothing finishes, or running with no one watching it.
  moveOn(dependencies, input, run, look).catch((error: unknown) =>
    keep(dependencies, input.orchestrator, run, `It wasn't moved: ${reasonOf(error, run)}`),
  );

const moveOn = async (
  dependencies: MoveDependencies,
  input: RunWatchInput,
  run: StoredRun,
  look: RunLook,
): Promise<MoveOutcome> => {
  const key = input.orchestrator;
  const { move } = run;

  if (!move) return { kept: 'The move was called off.' };

  if (move.next) return startNext(dependencies, key, { ...run, move }, move.next);

  if (!look.heard?.includes(move.token)) {
    const reason = look.note ?? 'it ended before it could wrap up.';

    return keep(dependencies, key, run, `It wasn't moved: ${reason}`);
  }

  const { item } = await orchestratorOf(dependencies, key);

  if (await dirty(dependencies, run, look)) {
    return keep(
      dependencies,
      key,
      run,
      "Its worktree has changes it didn't commit, so it wasn't moved. Ask it to commit them, then move it again.",
    );
  }

  const carried = await carriedBranch(dependencies, input, item, run, look);

  if ('refused' in carried) {
    return keep(dependencies, key, run, `It wasn't moved: ${carried.refused}`);
  }

  // Where a chat's run stops stays on its record, for when it comes back here: another instance
  // follows its own plan meanwhile.
  const fresh = movedRun(item, run, look, carried.branch);

  const next =
    move.url === dependencies.self().url
      ? fresh
      : { ...fresh, instance: { url: move.url, name: move.name } };

  if (!(await noteMove(dependencies, key, run, { ...carried, next }))) {
    return { kept: 'The move was called off.' };
  }

  const moving = {
    ...run,
    move: { ...move, ...(carried.branch ? { branch: carried.branch } : {}) },
  };

  return startNext(dependencies, key, moving, next);
};
