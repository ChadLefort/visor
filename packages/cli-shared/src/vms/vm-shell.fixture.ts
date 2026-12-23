import { execa } from 'execa';

// oxlint-disable-next-line visor/comments -- macOS has no setsid, which the supervisor needs only to start a process group
/** Runs what Visor sends a VM over ssh in a shell here, whose stdin stays open as ssh's does. */
export const runInShell = async (remote: string, input = '', env: Record<string, string> = {}) => {
  const child = execa(
    'bash',
    ['-c', `setsid() { [ "$1" = -- ] && shift; "$@"; }; export -f setsid; ${remote}`],
    { reject: false, stdin: 'pipe', env },
  );

  child.stdin?.write(`${Buffer.from(input).toString('base64')}\n`);

  const { stdout, stderr, exitCode = 2 } = await child;

  return { stdout, output: stderr, exitCode };
};
