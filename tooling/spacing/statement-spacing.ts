import { ROOT } from '../repo';
import { runStagedSpacing, runStatementSpacing } from './spacing-files';

const USAGE = 'Usage: statement-spacing.ts --check|--write|--staged [--exclude relative/path.ts]';

const runStagedCommand = async (root: string, excluded: string[]) => {
  const { fixed, blocked } = await runStagedSpacing(root, excluded);

  for (const path of fixed) console.log(path);

  for (const path of blocked) {
    console.error(
      `${path} needs statement spacing but has unstaged changes; spacing it would commit them.`,
    );
  }

  console.log(`Spaced ${fixed.length} staged files.`);

  if (blocked.length > 0) process.exitCode = 2;
};

const runSpacingCommand = async (root: string, mode: '--check' | '--write', excluded: string[]) => {
  const changed = await runStatementSpacing(root, mode, excluded);

  console.log(changed.join('\n'));
  console.log(
    `${changed.length} files ${mode === '--write' ? 'updated' : 'need statement spacing'}.`,
  );

  if (mode === '--check' && changed.length > 0) process.exitCode = 1;
};

const [mode, ...args] = process.argv.slice(2);
const excluded: string[] = [];

for (let index = 0; index < args.length; index += 2) {
  const path = args[index + 1];

  if (args[index] !== '--exclude' || !path) {
    throw new Error(USAGE);
  }

  excluded.push(path);
}

if (mode === '--staged') {
  await runStagedCommand(ROOT, excluded);
} else {
  if (mode !== '--check' && mode !== '--write') throw new Error(USAGE);

  await runSpacingCommand(ROOT, mode, excluded);
}
