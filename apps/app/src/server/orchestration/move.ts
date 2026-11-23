import { randomUUID } from 'node:crypto';

import { cantCloneWords } from '@visor/shared/instance-refusal';
import { LinkedRepositoryReplySchema, PENDING_MARK } from '@visor/shared/linked-runs';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { captureGit } from '@/server/processes/git';
import { ItemDoc, requireItem, type StoredItem } from '@/server/workflow/documents';

import { noteRuns, runCopy, runKey, SplitDoc, type StoredRun } from './documents';
import { lineIds } from './lines';
import { fetchAndLand, type LandingDependencies } from './remote-landing';
import { askRemote, isRemote, placedOn, startRemote } from './remote-runs';
import { moveLine, type MoveOutcome, type RunLook } from './run-report';
import { dropMove, findRun, sendToRun, stopHere, stopReplacement } from './runs';
import {
  admitHere,
  modelOf,
  type RunWatchInput,
  type SplitDependencies,
  watchInput,
} from './split';

export type MoveDependencies = SplitDependencies & {
  /** How long a move waits on an instance that doesn't answer at all; tests shorten it. */
  moveWaitMs?: number;
  /** This instance, as the linked group names it, when it is linked. */
  self: () => { url: string; name: string } | undefined;
  landing: LandingDependencies;
};

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

const orchestrator = async (dependencies: MoveDependencies, key: string) => {
  const conversation = await dependencies.engine().conversationFor(key);
  const harness = dependencies.harness();
  const item = (await harness.snapshot(ItemDoc, conversation.id, dependencies.context))?.item;
  const split = await harness.snapshot(SplitDoc, conversation.id, dependencies.context);

  if (!item) throw refuse('That conversation is gone.');

  return { conversation, item, runs: split?.runs ?? [], used: split?.used ?? [] };
};

// Where a run is going: another linked instance, or this one by its own address.
const targetOf = (dependencies: MoveDependencies, instance: string) => {
  const self = dependencies.self();

  if (self && (instance === self.url || instance === self.name)) return { ...self, here: true };

  const other = dependencies.peers.other(instance);

  if (!other) throw refuse(`${instance} isn't a linked instance.`);

  return { ...other, here: false };
};

// The instance it moves to has to have the repository, or be able to clone it.
const checkTarget = async (
  dependencies: MoveDependencies,
  url: string,
  name: string,
  repository: string,
) => {
  const reply = await dependencies.peers.repository(url, repository).catch((error: unknown) => {
    if (error instanceof WorkflowControlError && error.code === 'invalid-request')
      throw refuse(`${name} needs updating before it can take a run.`);

    throw refuse(`${name} didn't answer, so the run stays where it is.`);
  });

  const answer = LinkedRepositoryReplySchema.safeParse(reply);

  if (!answer.success) throw refuse(`${name} needs updating before it can take a run.`);

  if (!answer.data.has && !answer.data.canClone)
    throw refuse(`${cantCloneWords(name, repository)}, so the run stays where it is.`);
};

// One move at a time: a second would overwrite the first while it finishes.
const refuseMoving = (run: StoredRun) => {
  if (run.move && !run.move.done)
    throw refuse(
      `"${run.title}" is already moving to ${run.move.name}. Wait for that to finish, or stop the run to call the move off.`,
    );
};

type SplitRuns = { runs: StoredRun[]; used: string[] };

// Starts a run's move on its split, the line its new run takes included.
const recordMove = (split: SplitRuns, key: string, move: NonNullable<StoredRun['move']>) => {
  const stored = split.runs.find((each) => each.key === key);

  if (!stored) return;

  // Checked again here, so two moves asked at once can't both begin.
  refuseMoving(stored);

  stored.move = move;
  split.used.push(move.line);
};

// Calls off a move that never began, giving back the line it took.
const forgetMove = (split: SplitRuns, key: string, line: string) => {
  const stored = split.runs.find((each) => each.key === key);

  if (stored?.move?.line === line) delete stored.move;

  split.used = split.used.filter((each) => each !== line);
};

const WRAP_UP = (to: string, token: string) =>
  `The owner is moving your part to ${to}, where a new run carries it on. Stop where you are: commit everything on your branch, then say where you got to: what is done, what is left, and anything you decided or ruled out. Don't start anything new.\n\n${moveLine(token)}`;

/**
 * Moves a run to another instance, or back here, on the owner's word. The run is asked to commit
 * and say where it got to; its watcher finishes the move once that turn settles. A run that isn't
 * working or waiting, one already there, or a target that can't take it is refused, and nothing
 * changes.
 */
export const moveRun = async (
  dependencies: MoveDependencies,
  key: string,
  name: string,
  instance: string,
  note?: string,
) => {
  const { conversation, item, runs, used } = await orchestrator(dependencies, key);
  const run = findRun(runs, name);

  if (!run) throw refuse(`This conversation has no run called ${name}.`);

  if (run.state !== 'working' && run.state !== 'waiting')
    throw refuse(`"${run.title}" isn't working or waiting, so there's nothing to move.`);

  refuseMoving(run);

  const target = targetOf(dependencies, instance);
  const current = run.instance?.url ?? dependencies.self()?.url;

  if (target.url === current) throw refuse(`"${run.title}" already runs on ${target.name}.`);

  const project = run.project ?? item.sourceRepo;
  const repository = project && (await dependencies.peers.identity(project));

  if (!target.here) await checkTarget(dependencies, target.url, target.name, repository ?? '');

  const [line = `${run.line}-moved`] = lineIds([`${run.line}-moved`], used);
  // Names the wrap-up message, so no other message can finish the move or hold it up.
  const token = randomUUID();

  const move = { url: target.url, name: target.name, line, token, ...(note ? { note } : {}) };

  await conversation.commit(
    async (tx) => recordMove(await tx.doc(SplitDoc, conversation.id), run.key, move),
    dependencies.context,
  );

  // A run whose instance doesn't take the message isn't moving: nothing changes.
  await sendToRun(dependencies, key, conversation, run, WRAP_UP(target.name, token)).catch(
    async (error: unknown) => {
      await conversation.commit(
        async (tx) => forgetMove(await tx.doc(SplitDoc, conversation.id), run.key, line),
        dependencies.context,
      );

      throw error;
    },
  );
};

// Changes the run left in its worktree without committing, which a move would leave behind.
const dirty = async (dependencies: MoveDependencies, run: StoredRun, look: RunLook) => {
  if (isRemote(run)) return Boolean(look.dirty);

  const conversation = await dependencies.engine().conversationFor(run.key);

  const workspace = (
    await dependencies.harness().snapshot(ItemDoc, conversation.id, dependencies.context)
  )?.item?.workspace;

  const status = workspace
    ? await captureGit(['-C', workspace, 'status', '--porcelain'], { stderr: 'ignore' })
    : undefined;

  return Boolean(status && status.code === 0 && status.stdout.trim());
};

const BRIEF_LIMIT = 8000;

// The new run's brief: the part as it was asked for, where the last run got to, and the branch.
const briefOf = (run: StoredRun, look: RunLook, branch: string | undefined, note?: string) => {
  const tail = [
    `### Where the last run of this part got to\n\n${look.answer ?? 'It said nothing about it.'}`,
    branch
      ? `Its work is on the branch \`${branch}\`. Carry on from there: call \`prepare_workspace\` with exactly that branch and build on it, rather than starting over.`
      : 'It committed nothing, so start the part afresh.',
    note,
  ]
    .filter(Boolean)
    .join('\n\n');

  const room = Math.max(BRIEF_LIMIT - tail.length - 2, 200);

  return `${(run.brief ?? run.title).slice(0, room)}\n\n${tail}`.slice(0, BRIEF_LIMIT);
};

// The run that takes the moved one's place: the same part and title on its new instance.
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
    // Each move is a try of its own on the instance it goes to.
    attempt: randomUUID(),
  };
};

// The move ends with the run where it is, reading `reason`, and any new run it started stopped.
const keep = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  reason: string,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestrator(dependencies, key);

  await dropMove(dependencies, conversation, key, run.key, (stored) => {
    stored.note = reason;
  });

  return { kept: reason };
};

// Words Visor wrote pass on; anything else, like a file error, becomes plain text.
const reasonOf = (error: unknown) =>
  error instanceof RequestError ? error.message : 'something went wrong on this instance.';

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
  }).catch((error: unknown) => ({ refused: `its branch didn't come here: ${reasonOf(error)}` }));

  if ('empty' in landed) return { branch: undefined };

  return 'landed' in landed ? { branch: landed.landed } : { refused: landed.refused };
};

// Stops the old run where it runs: as moved once the new one took over, or as stopped when it
// couldn't, so it reads as stopped there too until the owner writes to it.
const stopOld = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  state: 'moved' | 'stopped',
) => {
  if (isRemote(run)) {
    await askRemote(dependencies.peers, key, run, { action: 'stop' });

    return;
  }

  await stopHere(dependencies, run.key, state).catch(() => undefined);
};

// The new run is under way: the old one reads as moved and steps aside, and the new one takes its
// place, watched like any other. A move called off meanwhile already stopped the new run.
const completeMove = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  next: StoredRun,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestrator(dependencies, key);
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

// The new run never got going: the old one, which wrapped up, reads as stopped with why and where
// its work is, so the owner can write to it and carry on, and the new one is dropped.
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
  const { conversation } = await orchestrator(dependencies, key);
  let noted = false;

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(SplitDoc, conversation.id)).runs.find(
      (each) => each.key === run.key,
    );

    if (!stored?.move || stored.move.done) return;

    noted = true;

    if (change.branch) stored.move.branch = change.branch;

    stored.move.next = runCopy(change.next);
  }, dependencies.context);

  return noted;
};

const WAIT_MS = 10 * 60_000;

// The new run isn't under way yet: the run says it waits, until the instance takes it. One that
// hasn't answered at all for a while is given up, and the run stays where it is. A move called
// off meanwhile stops the new run, which may have started since the stop.
const waitForNext = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  next: StoredRun & { instance: NonNullable<StoredRun['instance']> },
  silent: boolean,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestrator(dependencies, key);
  const now = Date.now();
  const waiting = `Waiting for ${next.instance.name} to take it. Stop the run to call the move off.`;
  let state = 'gone' as 'waiting' | 'gone' | 'silent';

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(SplitDoc, conversation.id)).runs.find(
      (each) => each.key === run.key,
    );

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

  if (state === 'silent')
    return keep(
      dependencies,
      key,
      run,
      `${next.instance.name} didn't answer for 10 minutes, so it wasn't moved.`,
    );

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
  const { conversation, item } = await orchestrator(dependencies, key);
  const { move } = run;

  if (!isRemote(next)) {
    await admitHere(dependencies, conversation, item, next, move.branch);

    return completeMove(dependencies, key, run, next);
  }

  const answer = await startRemote(
    dependencies.peers,
    item,
    next,
    await modelOf(dependencies, conversation, run),
    move.branch ? { branch: move.branch, from: run.key } : undefined,
  );

  if (answer.kind === 'refused') return abandonMove(dependencies, key, run, answer.reason);

  if (answer.kind === 'away' || answer.look?.mark.startsWith(PENDING_MARK))
    return waitForNext(dependencies, key, run, next, answer.kind === 'away');

  if (answer.look?.state === 'failed' || answer.look?.state === 'stopped')
    return abandonMove(dependencies, key, run, answer.look.note ?? 'it was called off.');

  return completeMove(dependencies, key, run, {
    ...next,
    instance: placedOn(next.instance, answer),
  });
};

/**
 * Finishes a move once the run settled after being asked to wrap up: kept where it is when its
 * worktree has changes not committed or its branch can't come, else its branch goes on and a new
 * run starts on the instance it moves to. The old run reads as moved only once that one is under
 * way; if it never gets going, the old one reads as stopped, with why, for the owner to carry on.
 */
export const finishMove = (
  dependencies: MoveDependencies,
  input: RunWatchInput,
  run: StoredRun,
  look: RunLook,
): Promise<MoveOutcome> =>
  // Whatever goes wrong ends the move and stops any new run it started, so nothing is left
  // waiting on a move nothing finishes, or running with no one watching it.
  moveOn(dependencies, input, run, look).catch((error: unknown) =>
    keep(dependencies, input.orchestrator, run, `It wasn't moved: ${reasonOf(error)}`),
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

  // Noted already: ask again until it is under way, refused or called off.
  if (move.next) return startNext(dependencies, key, { ...run, move }, move.next);

  const { item } = await orchestrator(dependencies, key);

  if (await dirty(dependencies, run, look))
    return keep(
      dependencies,
      key,
      run,
      "Its worktree has changes it didn't commit, so it wasn't moved. Ask it to commit them, then move it again.",
    );

  const carried = await carriedBranch(dependencies, input, item, run, look);

  if ('refused' in carried)
    return keep(dependencies, key, run, `It wasn't moved: ${carried.refused}`);

  // Where a chat's run stops stays on its record, for when it comes back here: another instance
  // follows its own plan meanwhile.
  const fresh = movedRun(item, run, look, carried.branch);

  const next =
    move.url === dependencies.self()?.url
      ? fresh
      : { ...fresh, instance: { url: move.url, name: move.name } };

  if (!(await noteMove(dependencies, key, run, { ...carried, next })))
    return { kept: 'The move was called off.' };

  const moving = {
    ...run,
    move: { ...move, ...(carried.branch ? { branch: carried.branch } : {}) },
  };

  return startNext(dependencies, key, moving, next);
};
