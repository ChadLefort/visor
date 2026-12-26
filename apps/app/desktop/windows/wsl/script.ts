import { singleQuote } from '@visor/shared/terminal/shell-quote';

import type { Wsl, WslCall } from './command';

export type LinuxAccount = { distro: string; user?: string };

export const inDistro = ({ distro, user }: LinuxAccount, ...command: string[]) => [
  '--distribution',
  distro,
  ...(user ? ['--user', user] : []),
  '--exec',
  ...command,
];

// oxlint-disable-next-line visor/comments -- dash reads its script from stdin a block at a time, past the command it is running
/**
 * Runs `body` with `sh` in the account's home, `values` as its `$1`, `$2` and so on. All of it goes
 * over stdin, so a value is never in an argument that other programs can read. `sh` parses the whole
 * group before it runs any of it, so a script cut short does nothing.
 */
export const runScript = (
  wsl: Wsl,
  account: LinuxAccount,
  { body, values = [], ...limits }: { body: string; values?: string[] } & Omit<WslCall, 'args'>,
) =>
  wsl.run({
    args: inDistro(account, 'sh', '-s'),
    input: `{\ncd || exit\nset -- ${values.map(singleQuote).join(' ')}\n${body}\nexit\n} </dev/null\n`,
    ...limits,
  });
