import { resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');

const NOISE = [
  // Bun echoes every script it runs, so nested `bun run`s bury the output in their command lines.
  /^\$ /,
  // And says again, for each script around the one that failed, that it failed.
  /^error: script ".+" exited with code \d+$/,
  // Fallow reads the `cd ../..` in the apps' package scripts as an entry point, and warns on every
  // run that it skipped it. No setting in .fallowrc.jsonc reaches that warning, and silencing all
  // of Fallow's warnings would hide ones that matter.
  /WARN Skipped \d+ package\.json entry points? outside project root/,
];

/** `output` without colour codes, Bun's echoed commands, Fallow's known warning or extra blank lines. */
export const readable = (output: string) =>
  Bun.stripANSI(output)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => !NOISE.some((noise) => noise.test(line)))
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();

/** Runs Fallow from the repository root, passing on what it warns bar the known noise. */
export const fallow = (args: string[]) => {
  const ran = Bun.spawnSync(['fallow', ...args], { cwd: REPO });
  const warnings = readable(ran.stderr.toString());

  if (warnings) console.error(warnings);

  return { exitCode: ran.exitCode, stdout: ran.stdout.toString() };
};
