import * as z from 'zod/mini';

import type { LiveTool } from './types';

const ChoiceSchema = z.object({ id: z.string(), label: z.string() });

/** A question the agent put to the owner, with the answers it offers. */
export const PermissionRequestSchema = z.object({
  id: z.string(),
  title: z.string(),
  options: z.array(ChoiceSchema),
});

export type PermissionRequest = z.infer<typeof PermissionRequestSchema>;

/** A chat's permission modes as its agent offers them, and the one it is on. */
export const AccessSchema = z.object({
  current: z.string(),
  choices: z.array(ChoiceSchema),
});

export type Access = z.infer<typeof AccessSchema>;

/** The live tool a question waiting on the owner shows as, with the question as its arguments. */
export const PERMISSION_TOOL = 'permission';

export const permissionOf = (tools: readonly LiveTool[]) => {
  const tool = tools.find(({ name }) => name === PERMISSION_TOOL);

  if (!tool) return undefined;

  try {
    const parsed = PermissionRequestSchema.safeParse(JSON.parse(tool.arguments));

    return parsed.success ? parsed.data : undefined;
  } catch {
    // Arguments that aren't JSON are no question.
    return undefined;
  }
};
