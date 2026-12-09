import { APPLY_SLOT, CouncilLineupSchema, slotId } from '@visor/shared/agents/council';
import type { CouncilLineup, CouncilSlot } from '@visor/shared/agents/council';
import { parseModelReference, THINKING_LEVELS } from '@visor/shared/models/model-options';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import * as z from 'zod';

// One row of Pi's `bestOfN` lineup, as its prompt files write it. `cwd` is Pi's own and ignored.
const PiSlotSchema = z.object({
  agent: z.string().min(1).optional(),
  subagent: z.union([z.string().min(1), z.boolean()]).optional(),
  model: z.string().min(3).optional(),
  thinking: z.string().optional(),
  effort: z.string().optional(),
  count: z.int().min(1).optional(),
  taskSuffix: z.string().optional(),
  task: z.string().optional(),
  cwd: z.unknown().optional(),
});

type PiSlot = z.infer<typeof PiSlotSchema>;

const BestOfNSchema = z.object({
  worktree: z.boolean().optional(),
  reviewerContext: z.string().optional(),
  workers: z.array(PiSlotSchema).optional(),
  reviewers: z.array(PiSlotSchema).optional(),
  finalApplier: PiSlotSchema.optional(),
});

const levelOf = (value: string | undefined, field: string) => {
  if (value === undefined) return undefined;

  const level = THINKING_LEVELS.find((item) => item === value);

  if (!level) throw new Error(`"${value}" isn't a thinking level, in ${field}.`);

  return level;
};

// `provider/model` or `provider/model:level`; without a level, `thinking`, then `effort`.
const modelOf = (slot: PiSlot, field: string) => {
  if (!slot.model) return undefined;

  const parsed = parseModelReference(slot.model);

  if (!parsed) throw new Error(`Name the model as provider/model, in ${field}.`);

  const level: ThinkingLevel | undefined =
    parsed.thinkingLevel ?? levelOf(slot.thinking, field) ?? levelOf(slot.effort, field);

  return {
    provider: parsed.provider,
    modelId: parsed.modelId,
    ...(level ? { thinkingLevel: level } : {}),
  };
};

const agentOf = (slot: PiSlot) =>
  slot.agent ?? (typeof slot.subagent === 'string' ? slot.subagent : undefined);

const slotOf = (slot: PiSlot, id: string, field: string, fallbackAgent?: string): CouncilSlot => {
  const agent = agentOf(slot) ?? fallbackAgent;
  const model = modelOf(slot, field);

  return {
    id,
    count: slot.count ?? 1,
    ...(agent ? { agent } : {}),
    ...(model ? { model } : {}),
    ...(slot.taskSuffix?.trim() ? { focus: slot.taskSuffix.trim() } : {}),
    ...(slot.task?.trim() ? { task: slot.task.trim() } : {}),
  };
};

const issueText = (error: z.core.$ZodError | { issues: readonly { message: string }[] }) =>
  error.issues[0]?.message ?? 'Its lineup is unreadable.';

/**
 * A council's lineup from Pi's `bestOfN` block. No workers is one general helper and no reviewers
 * is one reviewer, which is the subagent named Reviewer when there is one. Throws what's wrong.
 */
export const lineupOf = (bestOfN: unknown, reviewer: string | undefined): CouncilLineup => {
  const parsed = BestOfNSchema.safeParse(bestOfN ?? {});

  if (!parsed.success) {
    throw new Error(`Its bestOfN block is unreadable: ${issueText(parsed.error)}`);
  }

  const { workers = [], reviewers = [], finalApplier } = parsed.data;
  const mode = parsed.data.worktree === true ? 'changes' : 'review';

  const lineup = CouncilLineupSchema.safeParse({
    mode,
    workers: (workers.length ? workers : [{}]).map((slot, index) =>
      slotOf(slot, slotId('workers', index + 1), `worker ${index + 1}`),
    ),
    reviewers: (reviewers.length ? reviewers : [{}]).map((slot, index) =>
      slotOf(slot, slotId('reviewers', index + 1), `reviewer ${index + 1}`, reviewer),
    ),
    ...(finalApplier ? { apply: slotOf(finalApplier, APPLY_SLOT, 'finalApplier') } : {}),
    digest: parsed.data.reviewerContext === 'compact',
  });

  if (!lineup.success) throw new Error(issueText(lineup.error));

  return lineup.data;
};
