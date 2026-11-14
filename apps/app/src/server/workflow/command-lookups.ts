import { capture } from '@/server/processes/capture';
import { captureGit } from '@/server/processes/git';

import { type RerunTarget } from './command-analysis';

// A command's trimmed output, or undefined when it fails, prints nothing or takes too long.
const output = async (command: string[], cwd?: string) => {
  try {
    const options = {
      cwd,
      stderr: 'ignore' as const,
      signal: AbortSignal.timeout(15_000),
    };

    const { code, stdout } = await (command[0] === 'git'
      ? captureGit(command.slice(1), options)
      : capture(command, options));

    return code === 0 && stdout.trim() ? stdout.trim() : undefined;
  } catch {
    // Unknown Git or GitHub metadata leaves guarded operations refused.
    return undefined;
  }
};

/** What started the run, or a job's run: GitHub's event name, or undefined when it can't say. */
export type RunEvent = (target: RerunTarget, cwd?: string) => Promise<string | undefined>;

// The owner's gh, read-only, in the agent's worktree so a bare id finds its repository.
export const ghRunEvent: RunEvent = ({ run, job, repo }, cwd) =>
  output(
    [
      'gh',
      'run',
      'view',
      ...(job ? ['--job', job] : [run ?? '']),
      ...(repo ? ['-R', repo] : []),
      '--json',
      'event',
      '--jq',
      '.event',
    ],
    cwd,
  );

/** The branch checked out in a folder, or undefined when it can't be read, like a detached HEAD. */
export type CheckedOutBranch = (dir: string) => Promise<string | undefined>;

export const gitCheckedOut: CheckedOutBranch = (dir) =>
  output(['git', '-C', dir, 'symbolic-ref', '--quiet', '--short', 'HEAD']);

/** The repository's own default branch, for one that isn't called main or master. */
export type RemoteDefaultBranch = (dir: string) => Promise<string | undefined>;

export const gitDefaultBranch: RemoteDefaultBranch = async (dir) =>
  (
    await output([
      'git',
      '-C',
      dir,
      'symbolic-ref',
      '--quiet',
      '--short',
      'refs/remotes/origin/HEAD',
    ])
  )?.replace(/^origin\//, '');
