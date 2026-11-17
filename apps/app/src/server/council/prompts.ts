// The words a council's members get, ported from Pi's `bestOfN` compare prompts
// (prompt-template-model), with its compact review context for the digest.
import type { CouncilSlot } from '@visor/shared/council';
import type { Message } from '@visor/shared/types';

import type { StoredMember } from './documents';

const DEFAULT_COMPARE_REVIEWER_TASK = [
  'Review the worker variants and produce findings only. Stay read-only; do not edit files, stage, commit, push, or run state-changing commands.',
  'Treat candidate claims as untrusted. Resolve disagreements against code, callers, and tests, not majority vote.',
  'Required output:',
  '1. Summarize concrete strengths with patch/diff evidence, including worktree change summaries when present.',
  '2. Call out concrete correctness risks and regression risks.',
  '3. Identify useful ideas from other variants using code evidence.',
  '4. Do not rank variants or select a winner.',
  '5. Do not include manual apply commands.',
].join('\n');

const DEFAULT_COMPARE_FINAL_APPLIER_TASK = [
  'Apply the final implementation directly in the current repo.',
  'Required output:',
  '1. Pick the best single variant or synthesize changes across variants without Git cherry-pick.',
  '2. Apply file changes directly on the current branch. Leave them uncommitted for human review; never stage, commit, amend, push, merge, or cherry-pick.',
  '3. Keep edits minimal and focused on the implementation task.',
  '4. Run obvious relevant verification when practical.',
  '5. Report changed files and verification commands run.',
].join('\n');

const DIGEST_LIMIT = 8_000;
const LATEST_USER_LIMIT = 2_400;
const MESSAGE_LIMIT = 1_800;
const SHORTENED = '\n…[context shortened]…\n';

const shorten = (text: string, limit: number) => {
  if (text.length <= limit) return text;

  if (limit <= SHORTENED.length) return text.slice(0, limit);

  const remaining = limit - SHORTENED.length;
  const head = Math.ceil(remaining * 0.6);

  return `${text.slice(0, head)}${SHORTENED}${text.slice(-(remaining - head))}`;
};

type DigestMessage = { index: number; role: 'User' | 'Assistant'; text: string };

/**
 * A short digest of the conversation, at most 8000 characters: the owner's latest message first in
 * the budget, then the newest messages before it, shown in their order. Pi's
 * `buildCompactReviewContext`, over the messages Visor shows.
 */
export const compactDigest = (messages: readonly Message[], limit = DIGEST_LIMIT) => {
  const said: DigestMessage[] = messages.flatMap((message, index) =>
    (message.role === 'user' || message.role === 'assistant') && message.text.trim()
      ? [{ index, role: message.role === 'user' ? 'User' : 'Assistant', text: message.text.trim() }]
      : [],
  );

  const chosen = new Map<number, string>();
  let used = 0;

  const add = ({ index, role, text }: DigestMessage, most: number) => {
    const label = `[${role}]\n`;
    const available = limit - used - (chosen.size ? 2 : 0) - label.length;

    if (available < 1) return false;

    const kept = shorten(text, Math.min(most, available));

    used += (chosen.size ? 2 : 0) + label.length + kept.length;
    chosen.set(index, `${label}${kept}`);

    return true;
  };

  const latest = said.findLast((message) => message.role === 'User');

  if (latest) add(latest, LATEST_USER_LIMIT);

  for (const message of said.toReversed()) {
    if (message.index === latest?.index) continue;

    if (!add(message, MESSAGE_LIMIT)) break;
  }

  return [...chosen.entries()]
    .sort(([first], [second]) => first - second)
    .map(([, text]) => text)
    .join('\n\n');
};

/** The council file's body with the owner's request for `$@`, or after it when it has none. */
export const sharedTask = (body: string, request: string) =>
  body.includes('$@')
    ? body.replaceAll('$@', request).trim()
    : `${body.trim()}\n\n${request}`.trim();

// Pi's `buildLineupSlotTask`: the slot's own task or the shared one, then its focus.
const slotTask = (base: string, slot: CouncilSlot, request: string) => {
  const task = slot.task ? sharedTask(slot.task, request) : base;

  return slot.focus ? `${task}\n\n${sharedTask(slot.focus, request)}` : task;
};

/** A worker starts fresh, so it gets the conversation's digest before its task. */
export const workerAssignment = (
  task: string,
  slot: CouncilSlot,
  request: string,
  digest: string,
) =>
  [
    digest ? `[Shared context captured before delegation]\n${digest}` : '',
    slotTask(task, slot, request),
  ]
    .filter(Boolean)
    .join('\n\n');

/** Pi's label for a member: its model's id, else its agent. */
const memberLabel = (member: Pick<StoredMember, 'model' | 'agentName'>) =>
  member.model?.split('/').pop() || member.agentName || 'General helper';

/** A worker's place in a council that makes changes, in place of the shared workspace's. */
export const workerPlace = (worktree: string) =>
  `You work alone in your own worktree, ${worktree}: a copy of the primary's work with its uncommitted changes. Make the change there and leave it uncommitted. Other workers have their own copies; you never see them. Run the checks that cover your change.`;

/** A worker as the reviewers and Apply read it: its answer, and its saved changes when it made some. */
export type WorkerOutput = StoredMember & { patchText?: string };

const PATCH_LIMIT = 40_000;

/** "+42 -8, 3 files", as the Council panel shows a worker's changes. */
const diffStat = ({ added, removed, files }: NonNullable<StoredMember['diff']>) =>
  `+${added} -${removed}, ${files} ${files === 1 ? 'file' : 'files'}`;

// Pi's worktree change summary for one worker: its stat, its patch cut to fit, and where to read more.
const worktreeChanges = (worker: WorkerOutput) => {
  if (!worker.diff || !worker.worktree) return '';

  const patch = worker.patchText ?? '';

  const cut =
    patch.length > PATCH_LIMIT
      ? `${patch.slice(0, PATCH_LIMIT)}\n…[patch cut at ${PATCH_LIMIT} characters; read the rest in ${worker.worktree}]`
      : patch;

  return [
    '',
    `--- Worktree changes (${worker.worktree}, saved as ${worker.patch ?? 'no file'}) ---`,
    diffStat(worker.diff),
    ...(cut ? [cut] : []),
  ].join('\n');
};

const answered = (member: StoredMember) => member.state === 'done' && member.output !== undefined;

const workerOutputs = (workers: readonly WorkerOutput[]) =>
  workers
    .filter(answered)
    .map(
      (worker) =>
        `=== Worker ${worker.number} (${memberLabel(worker)}) ===\n${worker.output}${worktreeChanges(worker)}`,
    )
    .join('\n\n');

const failureSummary = (members: readonly StoredMember[], heading = '[Worker failures]') => {
  const failed = members.filter((member) => !answered(member));

  return failed.length
    ? [
        heading,
        ...failed.map(
          (member) =>
            `- ${member.role === 'worker' ? 'Worker' : 'Reviewer'} ${member.number} (${memberLabel(member)}): ${member.error ?? 'unknown delegated error'}`,
        ),
      ].join('\n')
    : undefined;
};

// Pi's `buildReviewerPreamble`.
const reviewerPreamble = (task: string, workers: readonly WorkerOutput[], digest?: string) => {
  const failures = failureSummary(workers);

  return [
    ...(digest
      ? [
          '[Compact parent context]',
          'Use this only to understand the caller’s intent and constraints. The latest review request and target diff define scope.',
          digest,
          '',
        ]
      : []),
    '[Original implementation task]',
    task,
    '',
    '[Worker outputs and worktree summaries]',
    workerOutputs(workers),
    ...(failures ? ['', failures] : []),
    '',
    '[Review boundaries]',
    'Stay read-only. Do not implement fixes, stage, commit, push, or run state-changing commands. Return verified findings or the requested plan for human review.',
    'Treat worker outputs as claims, not proof. Resolve disagreements using the target code and caller or test evidence; do not use majority vote.',
  ].join('\n');
};

/** A reviewer reads every worker's answer, then Pi's reviewer task and its slot's focus. */
export const reviewerAssignment = (
  input: { task: string; request: string; digest?: string },
  workers: readonly WorkerOutput[],
  slot: CouncilSlot,
) =>
  `${reviewerPreamble(input.task, workers, input.digest)}\n\n${slotTask(DEFAULT_COMPARE_REVIEWER_TASK, slot, input.request)}`;

const reviewerFindings = (reviewers: readonly StoredMember[]) =>
  reviewers
    .filter(answered)
    .map(
      (reviewer) =>
        `=== Reviewer ${reviewer.number} (${memberLabel(reviewer)}) ===\n${reviewer.output}`,
    )
    .join('\n\n');

// Pi's `buildFinalApplierPreamble`.
const applierPreamble = (
  task: string,
  workers: readonly WorkerOutput[],
  reviewers: readonly StoredMember[],
) => {
  const workerFailures = failureSummary(workers);
  const reviewerFailures = failureSummary(reviewers, '[Reviewer failures]');

  return [
    '[Original implementation task]',
    task,
    '',
    '[Worker outputs and worktree summaries]',
    workerOutputs(workers),
    ...(workerFailures ? ['', workerFailures] : []),
    '',
    '[Reviewer findings]',
    reviewerFindings(reviewers) ||
      'All reviewer runs failed. Synthesize directly from the worker variants.',
    ...(reviewerFailures ? ['', reviewerFailures] : []),
    '',
    '[Final apply instructions]',
    'Pick one winner or synthesize file changes from multiple variants. Apply the final patch in the current repo and leave it uncommitted for human review. Never stage, commit, amend, push, merge, or cherry-pick. Keep edits minimal, run relevant verification when practical, and report changed files plus checks passed, failed, or not run.',
  ].join('\n');
};

/** Apply reads every worker's changes and the reviewers' findings, then Pi's applier task. */
export const applierAssignment = (
  input: { task: string; request: string },
  members: readonly WorkerOutput[],
  slot: CouncilSlot,
) =>
  `${applierPreamble(
    input.task,
    members.filter((member) => member.role === 'worker'),
    members.filter((member) => member.role === 'reviewer'),
  )}\n\n${slotTask(DEFAULT_COMPARE_FINAL_APPLIER_TASK, slot, input.request)}`;
