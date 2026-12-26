import { autoTheme, readablePalette } from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';
import * as z from 'zod/mini';

const color = () => z.string().check(z.regex(/^#[0-9a-f]{6}$/));

export const LaunchColorsSchema = z.object({
  background: color(),
  text: color(),
  dim: color(),
  accent: color(),
  sidebar: z.optional(color()),
  dots: z.boolean(),
  auto: z.optional(z.boolean()),
});

export type LaunchColors = z.infer<typeof LaunchColorsSchema>;

export const autoLaunchColors = (scheme: Scheme): LaunchColors => {
  const { bg, text, dim, accent, sidebar } = readablePalette(autoTheme(scheme));

  return { background: bg, text, dim, accent, sidebar, dots: true, auto: true };
};
