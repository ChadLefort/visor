/** Seconds per character. */
export const TYPE_STEP = 0.045;

export const typedText = (text: string, elapsed: number) =>
  text.slice(0, Math.max(0, Math.min(text.length, Math.floor(elapsed / TYPE_STEP))));

export const typingTime = (text: string) => text.length * TYPE_STEP;
