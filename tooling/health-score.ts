import { resolve } from 'node:path';

import * as z from 'zod/mini';

const REPO = resolve(import.meta.dir, '..');

/** The lowest health score `bun run health` passes. */
const FLOOR = 92;

const ScoreSchema = z.object({ health_score: z.object({ score: z.number() }) });

const scored = Bun.spawnSync(
  ['fallow', 'health', '--score', '--min-score', String(FLOOR), '--format', 'json', '--quiet'],
  { cwd: REPO, stderr: 'inherit' },
);

const score = ScoreSchema.safeParse(JSON.parse(scored.stdout.toString() || 'null'));

if (!score.success) {
  console.error('Fallow gave no health score.');
  process.exit(scored.exitCode || 1);
}

const { score: value } = score.data.health_score;
const margin = Math.round((value - FLOOR) * 10) / 10;

// A score that sits just above its floor fails on the next small change, so it says so first.
if (margin < 0) console.error(`Health score ${value} is under the floor of ${FLOOR}.`);
else if (margin < 1) console.log(`Health score ${value}, ${margin} above the floor of ${FLOOR}.`);

process.exit(scored.exitCode);
