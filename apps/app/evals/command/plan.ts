import * as z from 'zod/mini';

import { CODEMODE_CASES } from '../codemode/cases';
import { TOOL_CASES } from '../tools/cases';

export const SUITES = { tools: TOOL_CASES, codemode: CODEMODE_CASES };

export const PlanSchema = z.object({
  label: z.string(),
  commit: z.string(),
  model: z.string().check(z.regex(/^claude-[\w-]+$/, 'Evals only run Claude models.')),
  suite: z.enum(['tools', 'codemode']),
  codemode: z.enum(['on', 'off', 'both']),
  reps: z.coerce.number().check(z.int(), z.minimum(1), z.maximum(20)),
  atOnce: z.coerce.number().check(z.int(), z.minimum(1), z.maximum(4)),
  only: z.optional(z.string()),
  heldOut: z.boolean(),
});

export type Plan = z.infer<typeof PlanSchema>;
