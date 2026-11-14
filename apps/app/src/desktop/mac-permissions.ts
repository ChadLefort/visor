import { MAC_PERMISSIONS } from '@visor/shared/setup';
import * as z from 'zod/mini';

const MacPermissionActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), permission: z.enum(MAC_PERMISSIONS) }),
  z.object({ action: z.literal('reveal') }),
  z.object({ action: z.literal('network') }),
]);

export type MacPermissionAction = z.infer<typeof MacPermissionActionSchema>;

/** What a page asks of macOS's privacy settings, with an id its answer comes back with. */
export const MacPermissionRequestSchema = z.intersection(
  MacPermissionActionSchema,
  z.object({ id: z.int().check(z.gte(1)) }),
);
