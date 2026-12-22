import { ONE_DARK } from '@visor/shared/appearance/themes';
import * as z from 'zod/mini';

const HEX = /^#[0-9a-f]{6}$/;

export const LaunchColorsSchema = z.object({
  background: z.string().check(z.regex(HEX)),
  accent: z.string().check(z.regex(HEX)),
});

export type LaunchColors = z.infer<typeof LaunchColorsSchema>;

export const DEFAULT_LAUNCH_COLORS: LaunchColors = {
  background: ONE_DARK.panel,
  accent: ONE_DARK.accent,
};
