import { z } from 'zod';

const stepSchema = z.discriminatedUnion('type', [
  // Multi-character keys are OpenTUI KeyCodes names such as RETURN.
  z.object({ type: z.literal('press'), key: z.string() }),
  z.object({ type: z.literal('type'), text: z.string() }),
  z.object({ type: z.literal('wait'), text: z.string() }),
  z.object({ type: z.literal('focus'), text: z.string() }),
  z.object({ type: z.literal('snapshot'), name: z.string() }),
]);

export const scriptSchema = z.object({
  repo: z.string(),
  root: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  docker: z.boolean(),
  catalog: z.array(z.string()),
  running: z.array(z.string()),
  failStart: z.string().optional(),
  steps: z.array(stepSchema),
});

export const resultSchema = z.object({
  error: z.string().optional(),
  frames: z.record(z.string(), z.string()),
  calls: z.array(z.tuple([z.string(), z.record(z.string(), z.unknown())])),
});

export type Step = z.infer<typeof stepSchema>;

export type Script = z.infer<typeof scriptSchema>;
