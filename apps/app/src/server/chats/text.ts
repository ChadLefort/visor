/** `text` cut to `max` characters, ending in an ellipsis when it was longer. */
export const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** The first line with something on it, trimmed and clipped to `max`, or `fallback`. */
export const firstLine = (text: string, max: number, fallback: string) =>
  clip(
    text
      .split('\n')
      .find((line) => line.trim())
      ?.trim() || fallback,
    max,
  );
