import { ROOT } from '../repo';
import { runStagedSpacing, runStatementSpacing } from './spacing-files';

const USAGE = 'Usage: statement-spacing.ts --check|--write|--staged';

const runStagedCommand = async (root: string) => {
  const { fixed, blocked } = await runStagedSpacing(root);

  for (const path of fixed) console.log(path);

  for (const path of blocked) {
    console.error(
      `${path} needs statement spacing but has unstaged changes; spacing it would commit them.`,
    );
  }

  console.log(`Spaced ${fixed.length} staged files.`);

  if (blocked.length > 0) process.exitCode = 2;
};

const runSpacingCommand = async (root: string, mode: '--check' | '--write') => {
  const changed = await runStatementSpacing(root, mode);

  console.log(changed.join('\n'));
  console.log(
    `${changed.length} files ${mode === '--write' ? 'updated' : 'need statement spacing'}.`,
  );

  if (mode === '--check' && changed.length > 0) process.exitCode = 1;
};

const [mode] = process.argv.slice(2);

if (mode === '--staged') {
  await runStagedCommand(ROOT);
} else {
  if (mode !== '--check' && mode !== '--write') throw new Error(USAGE);

  await runSpacingCommand(ROOT, mode);
}
