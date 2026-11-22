/**
 * The shimmer over "thinking" while a reply is under way: each pass takes `periodMs`, each letter
 * starts `staggerMs` after the one before, and the text colour shows up to `peak` a `rise` share
 * of the way through a pass and is gone again by `fall`, until the next. The web draws it with
 * working-message.css.
 */
export const WORKING_SHIMMER = {
  periodMs: 2800,
  staggerMs: 60,
  peak: 0.65,
  rise: 0.18,
  fall: 0.36,
} as const;
