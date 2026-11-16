import { LinkedRepositoryReplySchema } from '@visor/shared/linked-runs';
import { WorkflowControlError } from '@visor/shared/responses';

import { captureGit } from '@/server/processes/git';
import { ItemDoc, requireItem, type StoredItem } from '@/server/workflow/documents';

import { noteRuns, runKey, SplitDoc, type StoredRun } from './documents';
import { lineIds } from './lines';
import { fetchAndLand, type LandingDependencies } from './remote-landing';
import { askRemote, isRemote, placedOn, startRemote } from './remote-runs';
import { moveLine, type RunLook } from './run-report';
import { findRun, sendToRun, stopHere } from './runs';
import {
  admitHere,
  modelOf,
  type RunWatchInput,
  type SplitDependencies,
  watchInput,
} from './split';

export type MoveDependencies = SplitDependencies & {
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
    throw refuse(
      `${name} hasn't got ${repository} and can't clone it, so the run stays where it is.`,
    );
};

// One move at a time: a second would overwrite the first while it finishes.
const refuseMoving = (run: StoredRun) => {
  if (run.move && !run.move.done)
    throw refuse(`"${run.title}" is already moving to ${run.move.name}. Wait for that to finish.`);
};

const WRAP_UP = (to: string, line: string) =>
  `The owner is moving your part to ${to}, where a new run carries it on. Stop where you are: commit everything on your branch, then say where you got to: what is done, what is left, and anything you decided or ruled out. Don't start anything new.\n\n${moveLine(line)}`;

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

  await conversation.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, conversation.id);
    const stored = split.runs.find((each) => each.key === run.key);

    if (!stored) return;

    // Checked again here, so two moves asked at once can't both begin.
    refuseMoving(stored);

    stored.move = {
      url: target.url,
      name: target.name,
      line,
      ...(note ? { note } : {}),
    };
    split.used.push(line);
  }, dependencies.context);

  // A run whose instance doesn't take the message isn't moving: nothing changes.
  await sendToRun(dependencies, key, conversation, run, WRAP_UP(target.name, line)).catch(
    async (error: unknown) => {
      await conversation.commit(async (tx) => {
        const split = await tx.doc(SplitDoc, conversation.id);
        const stored = split.runs.find((each) => each.key === run.key);

        if (stored?.move?.line === line) delete stored.move;

        split.used = split.used.filter((each) => each !== line);
      }, dependencies.context);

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
    ...(run.model ? { model: { ...run.model } } : {}),
    ...(run.chat ? { chat: true as const } : {}),
  };
};

/** A move done, or kept from happening with the reason the run reads. */
export type MoveOutcome = 'moved' | { kept: string };

const keep = async (
  dependencies: MoveDependencies,
  key: string,
  run: StoredRun,
  reason: string,
): Promise<MoveOutcome> => {
  const { conversation } = await orchestrator(dependencies, key);

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(SplitDoc, conversation.id)).runs.find(
      (each) => each.key === run.key,
    );

    if (!stored) return;

    delete stored.move;
    stored.note = reason;
  }, dependencies.context);

  return { kept: reason };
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
  });

  if ('empty' in landed) return { branch: undefined };

  return 'landed' in landed ? { branch: landed.landed } : { refused: landed.refused };
};

// Starts the new run where it goes; a remote one fetches the branch from this instance first.
const startMoved = async (
  dependencies: MoveDependencies,
  conversation: Awaited<ReturnType<typeof orchestrator>>['conversation'],
  item: StoredItem,
  run: StoredRun,
  next: StoredRun,
  branch: string | undefined,
) => {
  const move = run.move;

  if (!move) return { refused: 'The move was called off.' };

  const self = dependencies.self();

  if (move.url === self?.url) {
    await admitHere(dependencies, conversation, item, next, branch);

    return { next };
  }

  const remote = { ...next, instance: { url: move.url, name: move.name } };
  const model = await modelOf(dependencies, conversation, run);

  const answer = await startRemote(
    dependencies.peers,
    item,
    remote,
    model,
    branch ? { branch, from: run.key } : undefined,
  );

  return answer.kind === 'answered'
    ? { next: { ...remote, instance: placedOn(remote.instance, answer) } }
    : { refused: answer.reason };
};

// The old run steps aside: stopped where it runs, read as moved, while the new one takes over.
const stepAside = async (dependencies: MoveDependencies, key: string, run: StoredRun) => {
  if (isRemote(run)) {
    await askRemote(dependencies.peers, key, run, { action: 'stop' });

    return;
  }

  await stopHere(dependencies, run.key, 'moved').catch(() => undefined);
};

/**
 * Finishes a move once the run settled after being asked to wrap up: refused when its worktree
 * has changes not committed, else its branch goes on and a new run takes its place on the
 * instance it moves to. The old run reads as moved, and no longer holds the Run stage open.
 */
export const finishMove = async (
  dependencies: MoveDependencies,
  input: RunWatchInput,
  run: StoredRun,
  look: RunLook,
): Promise<MoveOutcome> => {
  const key = input.orchestrator;
  const { conversation, item } = await orchestrator(dependencies, key);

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

  const { branch } = carried;

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(SplitDoc, conversation.id)).runs.find(
      (each) => each.key === run.key,
    );

    if (stored?.move && branch) stored.move.branch = branch;
  }, dependencies.context);

  const started = await startMoved(
    dependencies,
    conversation,
    item,
    { ...run, ...(run.move && branch ? { move: { ...run.move, branch } } : {}) },
    movedRun(item, run, look, branch),
    branch,
  );

  if ('refused' in started)
    return keep(dependencies, key, run, `It wasn't moved: ${started.refused}`);

  await conversation.commit(async (tx) => {
    const current = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);
    const stored = split.runs.find((each) => each.key === run.key);

    if (!stored?.move) return;

    stored.state = 'moved';
    stored.movedTo = { url: stored.move.url, name: stored.move.name };
    stored.move.done = true;
    delete stored.waiting;
    delete stored.note;

    const next = { ...started.next, started: true as const };
    const watcher = await dependencies.watch(tx, undefined, watchInput(current, next));

    split.runs.push(watcher ? { ...next, watcher } : next);
    noteRuns(current, split.runs);
  }, dependencies.context);

  await stepAside(dependencies, key, run);

  return 'moved';
};
