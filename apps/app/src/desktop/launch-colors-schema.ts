import { ONE_DARK } from '@visor/shared/appearance/themes';
import * as z from 'zod/mini';

const color = () => z.string().check(z.regex(/^#[0-9a-f]{6}$/));

export const LaunchColorsSchema = z.object({
  background: color(),
  text: color(),
  dim: color(),
  accent: color(),
  dots: z.boolean(),
});

export type LaunchColors = z.infer<typeof LaunchColorsSchema>;

export const DEFAULT_LAUNCH_COLORS: LaunchColors = {
  background: ONE_DARK.bg,
  text: ONE_DARK.text,
  dim: ONE_DARK.dim,
  accent: ONE_DARK.accent,
  dots: true,
};
