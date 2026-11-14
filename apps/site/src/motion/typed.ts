/** The seconds between letters for every typed line on the site: one calm, steady pace. */
export const TYPE_STEP = 0.045;

/** How much of a line shows once it has been typing for `elapsed` seconds. */
export const typedText = (text: string, elapsed: number) =>
  text.slice(0, Math.max(0, Math.min(text.length, Math.floor(elapsed / TYPE_STEP))));

/** How long a line takes to type, in seconds. */
export const typingTime = (text: string) => text.length * TYPE_STEP;
