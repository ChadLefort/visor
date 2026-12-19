import * as z from 'zod/mini';

import { INSTRUCTIONS_LIMIT } from './instructions';

export const PROJECT_INSTRUCTIONS_RANGE = {
  min: 10_000,
  max: 200_000,
  step: 1000,
  default: INSTRUCTIONS_LIMIT,
} as const;

const RANGE = `Use a whole number from ${PROJECT_INSTRUCTIONS_RANGE.min} to ${PROJECT_INSTRUCTIONS_RANGE.max}.`;

export const ProjectInstructionsLimitSchema = z
  .int(RANGE)
  .check(
    z.gte(PROJECT_INSTRUCTIONS_RANGE.min, RANGE),
    z.lte(PROJECT_INSTRUCTIONS_RANGE.max, RANGE),
  );

export const projectInstructionsLimit = (settings: { projectInstructionsLimit?: number }) =>
  settings.projectInstructionsLimit ?? PROJECT_INSTRUCTIONS_RANGE.default;
