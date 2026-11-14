import * as z from 'zod/mini';

export const WINDOW_OPACITY = { min: 0.5, max: 1 } as const;

export const WINDOW_BLUR = { min: 0, max: 40 } as const;

/**
 * The Mac app window's see-through look, like Ghostty's background-opacity and
 * background-blur-radius: how much of the page's background shows, and how much the desktop
 * behind it blurs.
 */
export const WindowLookSchema = z.object({
  opacity: z.number().check(z.gte(WINDOW_OPACITY.min), z.lte(WINDOW_OPACITY.max)),
  blur: z
    .number()
    .check(z.refine(Number.isInteger), z.gte(WINDOW_BLUR.min), z.lte(WINDOW_BLUR.max)),
});

export type WindowLook = z.infer<typeof WindowLookSchema>;

export const DEFAULT_WINDOW_LOOK: WindowLook = { opacity: 1, blur: 0 };
