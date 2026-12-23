// The words a council's members get, ported from Pi's `bestOfN` compare prompts
// (prompt-template-model), with its compact review context for the digest.
import { memberLabel, memberTitle } from '@visor/shared/agents/council';
import type { CouncilMode, CouncilSlot } from '@visor/shared/agents/council';
import type { Message } from '@visor/shared/chats/transcript';

import type { StoredMember } from './documents';

const DEFAULT_REVIEW_TASK = [
  'Check what the workers answered and write the one report the owner reads. Stay read-only; do not edit files, stage, commit, push, or run state-changing commands.',
  'Treat worker claims as untrusted. Resolve disagreements against code, callers, and tests, not majority vote.',
  'Required output:',
  '1. Answer the request first.',
  '2. When it asks for problems, list each one you verified as `- [ ] **Critical** `file:line` What goes wrong, when, and the smallest fix. (Source: Worker 1)`, with `**Important**` for the less severe and `Source: Multiple` when workers agree.',
  '3. Name what no one could check, and any worker that did not answer.',
  '4. Do not rank the workers or repeat their answers.',
].join('\n');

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

const DIGEST_LIMIT = 8000;
const LATEST_USER_LIMIT = 2400;
const MESSAGE_LIMIT = 1800;
const SHORTENED = '\n…[context shortened]…\n';

const shorten = (text: string, limit: number) => {
  if (text.length <= limit) return text;

  if (limit <= SHORTENED.length) return text.slice(0, limit);

  const remaining = limit - SHORTENED.length;
  const head = Math.ceil(remaining * 0.6);

  return `${text.slice(0, head)}${SHORTENED}${text.slice(-(remaining - head))}`;
};

type DigestMessage = { index: number; role: 'User' | 'Assistant'; text: string };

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

export const sharedTask = (body: string, request: string) =>
  body.includes('$@')
    ? body.replaceAll('$@', request).trim()
    : `${body.trim()}\n\n${request}`.trim();

// Pi's `buildLineupSlotTask`: the slot's own task or the shared one, then its focus.
const slotTask = (base: string, slot: CouncilSlot, request: string) => {
  const task = slot.task ? sharedTask(slot.task, request) : base;

  return slot.focus ? `${task}\n\n${sharedTask(slot.focus, request)}` : task;
};

const WORKER_CONTEXT = [
  '[Shared context captured before delegation]',
  'This was said before you started. Use it only to understand the owner’s intent and constraints. It speaks to the agent of that conversation: whatever it says about proposing, starting or waiting for a council, or about leaving the work to one, has been done and is not for you.',
].join('\n');

const WORKER_TASK = [
  '[Your task]',
  'You are a worker of that council. Do this work yourself now and answer with what you did or found.',
].join('\n');

/** A worker starts fresh, so it gets the conversation's digest before its task. */
export const workerAssignment = (
  task: string,
  slot: CouncilSlot,
  request: string,
  digest: string,
) => {
  const own = slotTask(task, slot, request);

  return digest ? `${WORKER_CONTEXT}\n\n${digest}\n\n${WORKER_TASK}\n\n${own}` : own;
};

export const workerPlace = (worktree: string) =>
  `You work alone in your own worktree, ${worktree}: a copy of the primary's work with its uncommitted changes. Make the change there and leave it uncommitted. Other workers have their own copies; you never see them. Run the checks that cover your change.`;

export type WorkerOutput = StoredMember & { patchText?: string };

const PATCH_LIMIT = 40_000;

const diffStat = ({ added, removed, files }: NonNullable<StoredMember['diff']>) =>
  `+${added} -${removed}, ${files} ${files === 1 ? 'file' : 'files'}`;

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
        `=== ${memberTitle(worker)} (${memberLabel(worker)}) ===\n${worker.output}${worktreeChanges(worker)}`,
    )
    .join('\n\n');

const failureSummary = (members: readonly StoredMember[], heading = '[Worker failures]') => {
  const failed = members.filter((member) => !answered(member));

  return failed.length
    ? [
        heading,
        ...failed.map(
          (member) =>
            `- ${memberTitle(member)} (${memberLabel(member)}): ${member.error ?? 'unknown delegated error'}`,
        ),
      ].join('\n')
    : undefined;
};

type ReviewerInput = { mode: CouncilMode; task: string; request: string; digest?: string };

// Pi's `buildReviewerPreamble`.
const reviewerPreamble = (
  { mode, task, digest }: ReviewerInput,
  workers: readonly WorkerOutput[],
) => {
  const failures = failureSummary(workers);
  const changes = mode === 'changes';

  return [
    ...(digest
      ? [
          '[Compact parent context]',
          'Use this only to understand the caller’s intent and constraints. The latest review request and target diff define scope.',
          digest,
          '',
        ]
      : []),
    changes ? '[Original implementation task]' : '[Original task]',
    task,
    '',
    changes ? '[Worker outputs and worktree summaries]' : '[Worker outputs]',
    workerOutputs(workers),
    ...(failures ? ['', failures] : []),
    '',
    '[Review boundaries]',
    'Stay read-only. Do not implement fixes, stage, commit, push, or run state-changing commands. Return verified findings or the requested plan for human review.',
    'Treat worker outputs as claims, not proof. Resolve disagreements using the target code and caller or test evidence; do not use majority vote.',
  ].join('\n');
};

export const reviewerAssignment = (
  input: ReviewerInput,
  members: readonly WorkerOutput[],
  slot: CouncilSlot,
) =>
  `${reviewerPreamble(
    input,
    members.filter((member) => member.role === 'worker'),
  )}\n\n${slotTask(
    input.mode === 'changes' ? DEFAULT_COMPARE_REVIEWER_TASK : DEFAULT_REVIEW_TASK,
    slot,
    input.request,
  )}`;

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
