import { autoTheme } from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';
import * as z from 'zod/mini';

const HEX = /^#[0-9a-f]{6}$/;

export const LaunchColorsSchema = z.object({
  background: z.string().check(z.regex(HEX)),
  accent: z.string().check(z.regex(HEX)),
  auto: z.optional(z.boolean()),
});

export type LaunchColors = z.infer<typeof LaunchColorsSchema>;

export const autoLaunchColors = (scheme: Scheme): LaunchColors => {
  const { palette } = autoTheme(scheme);

  return { background: palette.panel, accent: palette.accent, auto: true };
};
