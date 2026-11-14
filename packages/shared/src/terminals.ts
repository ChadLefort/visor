import * as z from 'zod/mini';

const between = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max));

/** A shell's size in cells, as a terminal opens or resizes at. */
export const TerminalSizeSchema = z.object({ cols: between(2, 1000), rows: between(2, 500) });

export type TerminalSize = z.infer<typeof TerminalSizeSchema>;

/** What's typed or pasted, as the shell reads it. */
export const TerminalInputSchema = z.object({ data: z.string() });
