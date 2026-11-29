import * as z from 'zod/mini';

import { ModelChoiceSchema, ThinkingLevelSchema } from './types';

export const COUNCIL_WORKER_LIMIT = 8;

export const COUNCIL_REVIEWER_LIMIT = 4;

export const COUNCIL_TEXT_LIMIT = 8000;

/**
 * `review` workers only read, all in the conversation's own folder. `changes` workers each edit a
 * worktree of their own, and Apply brings the picked work back onto the conversation's branch.
 */
export const COUNCIL_MODES = ['review', 'changes'] as const;

export type CouncilMode = (typeof COUNCIL_MODES)[number];

export const COUNCIL_OUTCOMES = ['proposed', 'missing', 'busy', 'empty'] as const;

export type CouncilOutcome = (typeof COUNCIL_OUTCOMES)[number];

const SlotIdSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));

export const APPLY_SLOT = 'apply';

const SLOT_PREFIXES = { workers: 'w', reviewers: 'r' } as const;

export const slotId = (role: keyof typeof SLOT_PREFIXES, number: number) =>
  `${SLOT_PREFIXES[role]}${number}`;

const text = (max: number) => z.string().check(z.trim(), z.maxLength(max));

export const CouncilSlotSchema = z.strictObject({
  id: SlotIdSchema,
  /** A subagent definition by name; unset is a general helper. */
  agent: z.optional(z.string().check(z.minLength(1), z.maxLength(120))),
  /** Unset is the definition's own model, then the conversation's. */
  model: z.optional(ModelChoiceSchema),
  count: z.int().check(z.minimum(1), z.maximum(COUNCIL_WORKER_LIMIT)),
  /** Added after the shared task for this slot only (Pi's `taskSuffix`). */
  focus: z.optional(text(COUNCIL_TEXT_LIMIT)),
  /** Replaces the shared task for this slot (Pi's `task`). */
  task: z.optional(text(COUNCIL_TEXT_LIMIT)),
});

export type CouncilSlot = z.infer<typeof CouncilSlotSchema>;

const total = (slots: readonly CouncilSlot[]) => slots.reduce((sum, slot) => sum + slot.count, 0);

const uniqueIds = (lineup: { workers: CouncilSlot[]; reviewers: CouncilSlot[] }) => {
  const ids = [...lineup.workers, ...lineup.reviewers].map((slot) => slot.id);

  return new Set(ids).size === ids.length;
};

export const CouncilLineupSchema = z
  .strictObject({
    mode: z.enum(COUNCIL_MODES),
    workers: z.array(CouncilSlotSchema).check(
      z.minLength(1, 'Keep at least one worker.'),
      z.refine(
        (slots) => total(slots) <= COUNCIL_WORKER_LIMIT,
        `Run up to ${COUNCIL_WORKER_LIMIT} workers.`,
      ),
    ),
    reviewers: z.array(CouncilSlotSchema).check(
      z.minLength(1, 'Keep at least one reviewer.'),
      z.refine(
        (slots) => total(slots) <= COUNCIL_REVIEWER_LIMIT,
        `Run up to ${COUNCIL_REVIEWER_LIMIT} reviewers.`,
      ),
    ),
    apply: z.optional(CouncilSlotSchema),
    /** Reviewers get a short digest of the conversation (Pi's `reviewerContext: compact`). */
    digest: z.boolean(),
  })
  .check(
    z.refine(uniqueIds, 'Give each slot its own id.'),
    z.refine(
      (lineup) => lineup.mode === 'changes' || !lineup.apply,
      'Only a council that makes changes applies them.',
    ),
  );

export type CouncilLineup = z.infer<typeof CouncilLineupSchema>;

export const COUNCIL_SOURCES = ['visor', 'pi'] as const;

export const CouncilDefinitionSchema = z.object({
  name: z.string(),
  description: z.optional(z.string()),
  /** Visor's `councils` folders, or Pi's `prompts` folders. */
  source: z.enum(COUNCIL_SOURCES),
  scope: z.enum(['global', 'project']),
  path: z.string(),
  lineup: z.optional(CouncilLineupSchema),
  problem: z.optional(z.string()),
});

export type CouncilDefinition = z.infer<typeof CouncilDefinitionSchema>;

const SlotProblemSchema = z.object({ slot: SlotIdSchema, problem: z.string() });

export const CouncilProposalSchema = z.object({
  id: z.string(),
  council: z.string(),
  path: z.string(),
  request: z.string(),
  lineup: CouncilLineupSchema,
  problems: z.array(SlotProblemSchema),
});

export type CouncilProposal = z.infer<typeof CouncilProposalSchema>;

export const EditCouncilSchema = z.strictObject({
  id: z.string(),
  request: text(COUNCIL_TEXT_LIMIT).check(z.minLength(1, 'Say what the council works on.')),
  lineup: CouncilLineupSchema,
});

export type EditCouncil = z.infer<typeof EditCouncilSchema>;

export const COUNCIL_STALE =
  'The council changed since you last looked at it. Look again, then press Start.';

const COUNCIL_ROLES = ['worker', 'reviewer', 'apply'] as const;

const MEMBER_STATES = ['waiting', 'running', 'done', 'failed', 'stopped'] as const;

export type MemberState = (typeof MEMBER_STATES)[number];

const DiffStatSchema = z.object({ added: z.int(), removed: z.int(), files: z.int() });

export const CouncilMemberSchema = z.object({
  /** Its subagent record, once started, which opens its sheet. */
  agent: z.optional(z.string()),
  role: z.enum(COUNCIL_ROLES),
  number: z.int(),
  slot: SlotIdSchema,
  agentName: z.optional(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(ThinkingLevelSchema),
  state: z.enum(MEMBER_STATES),
  error: z.optional(z.string()),
  turns: z.optional(z.int()),
  tools: z.optional(z.int()),
  tokens: z.optional(z.int()),
  startedAt: z.optional(z.number()),
  endedAt: z.optional(z.number()),
  diff: z.optional(DiffStatSchema),
});

export type CouncilMember = z.infer<typeof CouncilMemberSchema>;

const ROLE_NAMES: Record<CouncilMember['role'], string> = {
  worker: 'Worker',
  reviewer: 'Reviewer',
  apply: 'Apply',
};

export const memberTitle = ({ role, number }: Pick<CouncilMember, 'role' | 'number'>) =>
  role === 'apply' ? ROLE_NAMES.apply : `${ROLE_NAMES[role]} ${number}`;

export const memberLabel = ({ model, agentName }: Pick<CouncilMember, 'model' | 'agentName'>) =>
  model?.split('/').pop() ?? agentName ?? 'General helper';

export const COUNCIL_PHASES = [
  'workers',
  'reviewers',
  /** `changes` only: waits for the owner's pick in Manual. */
  'decide',
  'apply',
  'done',
  'failed',
  'stopped',
] as const;

export type CouncilPhase = (typeof COUNCIL_PHASES)[number];

/** What lands on the conversation's branch: the reviewers' plan, one worker's changes, or nothing. */
export const COUNCIL_CHOICES = ['plan', 'worker', 'none'] as const;

const DECISION_STATES = ['running', 'done', 'failed'] as const;

export const CouncilDecisionSchema = z.object({
  choice: z.enum(COUNCIL_CHOICES),
  worker: z.optional(z.int()),
  state: z.enum(DECISION_STATES),
  error: z.optional(z.string()),
});

export type CouncilDecision = z.infer<typeof CouncilDecisionSchema>;

export const ApplyCouncilSchema = z
  .strictObject({
    choice: z.enum(COUNCIL_CHOICES),
    worker: z.optional(z.int().check(z.minimum(1), z.maximum(COUNCIL_WORKER_LIMIT))),
  })
  .check(
    z.refine(
      (pick) => (pick.choice === 'worker') === (pick.worker !== undefined),
      'Name a worker only when applying one worker.',
    ),
  );

export type ApplyCouncil = z.infer<typeof ApplyCouncilSchema>;

const CouncilReviewSchema = z.object({ number: z.int(), text: z.string() });

export const CouncilRunSchema = z.object({
  id: z.string(),
  council: z.string(),
  request: z.string(),
  mode: z.enum(COUNCIL_MODES),
  phase: z.enum(COUNCIL_PHASES),
  members: z.array(CouncilMemberSchema),
  reviews: z.array(CouncilReviewSchema),
  error: z.optional(z.string()),
  /** What the commits were when it started: what every worker saw. */
  base: z.optional(z.string()),
  decision: z.optional(CouncilDecisionSchema),
  startedAt: z.number(),
});

export type CouncilRun = z.infer<typeof CouncilRunSchema>;

/** A conversation's councils: the one waiting for Start, and the ones it ran, newest last. */
export const CouncilSchema = z.object({
  proposal: z.optional(CouncilProposalSchema),
  runs: z.array(CouncilRunSchema),
});

export type Council = z.infer<typeof CouncilSchema>;
