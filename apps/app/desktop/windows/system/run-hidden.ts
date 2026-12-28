type Options = { cwd?: string };

export const runHidden = async (program: string, args: readonly string[], options?: Options) => {
  const child = Bun.spawn([program, ...args], {
    ...options,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    windowsHide: true,
  });

  return (await child.exited) === 0;
};
