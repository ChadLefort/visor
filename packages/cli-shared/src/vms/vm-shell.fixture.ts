import { execa } from 'execa';

// oxlint-disable-next-line visor/comments -- bash stands in for ssh, with stdin held open as ssh's is; macOS has no setsid, which the supervisor needs only to start a process group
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
