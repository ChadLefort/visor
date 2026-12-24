import * as z from 'zod/mini';

const TimingsSchema = z.array(z.object({ name: z.string(), ms: z.number() }));

type Timing = z.infer<typeof TimingsSchema>[number];

export type TimedBench = 'frame' | 'endpoint' | 'turn';

const marker = (bench: TimedBench) => `${bench} timings: `;

export const timingsLine = (bench: TimedBench, timings: Timing[]) =>
  `${marker(bench)}${JSON.stringify(timings)}`;

export const printedTimings = (bench: TimedBench, output: string) => {
  const line = output.split('\n').find((candidate) => candidate.startsWith(marker(bench)));

  return line && TimingsSchema.parse(JSON.parse(line.slice(marker(bench).length)));
};
