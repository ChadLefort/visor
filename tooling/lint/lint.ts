import { run } from '../repo';
import { runAndroidApiPathLint } from './android-api-paths';
import { runChatFolderLint } from './chat-folders';
import { runCommentLint } from './comment-lint';
import { cliDoctorRules, doctorRules } from './doctor-rules';
import { runFeatureDirectoryLint } from './feature-directories';
import { runRequestLimitLint } from './request-limits';

if (process.argv.length > 2) {
  console.error('Usage: bun run lint');
  process.exit(2);
}

const ruleArgs = (rules: Record<string, string>) =>
  Object.entries(rules).flatMap(([rule, severity]) => ['--rule', `${rule}: ${severity}`]);

const doctorArgs = ruleArgs(doctorRules);
const cliArgs = ruleArgs(cliDoctorRules);

await run([process.execPath, 'apps/app/src/build/route-tree.ts']);

for (const args of [
  [],
  [
    '--rule',
    'typescript/*: off',
    ...doctorArgs,
    'apps/app/src',
    'apps/app/desktop',
    'apps/app/vite.config.ts',
    'apps/app/serve.ts',
    'apps/browser-extension',
    'apps/frame',
    'apps/site',
    'packages/editor',
    'packages/frame-shared',
    'packages/shared',
    'packages/testing',
    'packages/ui',
  ],
  ['--rule', 'typescript/*: off', ...cliArgs, 'apps/cli', 'packages/cli-shared'],
]) {
  const exitCode = await run(
    [process.execPath, '--no-env-file', '--no-script', 'lint', '--max-warnings', '0', ...args],
    { forward: ['SIGINT', 'SIGTERM'] },
  );

  if (exitCode !== 0) {
    process.exitCode = exitCode;
    break;
  }
}

if (!process.exitCode) process.exitCode = await runCommentLint();

if (!process.exitCode) process.exitCode = runFeatureDirectoryLint();

if (!process.exitCode) process.exitCode = runChatFolderLint();

if (!process.exitCode) process.exitCode = runAndroidApiPathLint();

if (!process.exitCode) process.exitCode = runRequestLimitLint();
