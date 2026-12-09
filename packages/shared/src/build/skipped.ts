export const SKIPPED = ' skipped: ';

export const skippedLine = (step: string, why: string) => `${step}${SKIPPED}${why}`;

const STEP_WORD = String.raw`[\w-]+(?::[\w-]+)*`;

const SKIPPED_LINE = new RegExp(`^${STEP_WORD}(?: ${STEP_WORD})*${SKIPPED}`);

export const isSkippedLine = (line: string) => SKIPPED_LINE.test(line);
