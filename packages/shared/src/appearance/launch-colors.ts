import * as z from 'zod/mini';

import { ONE_DARK } from './themes';

const HEX = /^#[0-9a-f]{6}$/;

/**
 * The colors the Mac app's window opens in, before the app's page draws: the theme's panel, which
 * the app's loader fills, and its accent, which lights the mascot's eye. This Mac's page sends them
 * whenever it draws a theme, and the app keeps them for its next launch.
 */
export const LaunchColorsSchema = z.object({
  background: z.string().check(z.regex(HEX)),
  accent: z.string().check(z.regex(HEX)),
});

export type LaunchColors = z.infer<typeof LaunchColorsSchema>;

/** Until a theme has drawn: One Dark's, the default theme's, as the launch image has. */
export const DEFAULT_LAUNCH_COLORS: LaunchColors = {
  background: ONE_DARK.panel,
  accent: ONE_DARK.accent,
};
