import * as z from 'zod/mini';

const ChoiceSchema = z.object({ id: z.string(), label: z.string() });

export const PermissionRequestSchema = z.object({
  id: z.string(),
  title: z.string(),
  options: z.array(ChoiceSchema),
});

export type PermissionRequest = z.infer<typeof PermissionRequestSchema>;

export const PERMISSION_ALLOW = 'Allow';

export const PERMISSION_DECLINE = 'Decline';
