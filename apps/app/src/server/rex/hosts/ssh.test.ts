import { expect, test } from 'bun:test';

import { probeArguments, sshEnvironment, tunnelArguments } from './ssh';

const options = (args: string[]) =>
  args.flatMap((arg, index) => (args[index - 1] === '-o' ? [arg] : []));

const PINNED = [
  'BatchMode=yes',
  'StrictHostKeyChecking=yes',
  'UpdateHostKeys=no',
  'PermitLocalCommand=no',
  'ForwardAgent=no',
  'ControlPath=none',
  'ForkAfterAuthentication=no',
];

test('a tunnel forwards one socket, pinned against what the owner config could add', () => {
  const args = tunnelArguments(
    { user: 'chell', host: 'atlas', port: 2222 },
    '/p/1.sock',
    '/run/rex.sock',
  );

  expect(options(args)).toEqual(expect.arrayContaining([...PINNED, 'ExitOnForwardFailure=yes']));
  expect(options(args)).not.toContain('ClearAllForwardings=yes');
  expect(args).toContain('-N');
  expect(args[args.indexOf('-L') + 1]).toBe('/p/1.sock:/run/rex.sock');
  expect(args.slice(-4)).toEqual(['-p', '2222', '--', 'chell@atlas']);
});

test('older ssh is told to skip the option it lacks before it reads it', () => {
  const read = options(tunnelArguments({ host: 'atlas' }, '/p/1.sock', '/r.sock'));

  expect(read.indexOf('IgnoreUnknown=ForkAfterAuthentication')).toBeLessThan(
    read.indexOf('ForkAfterAuthentication=no'),
  );
});

test('the probe forwards nothing and sends its command as one argument after the host', () => {
  const args = probeArguments({ host: 'atlas' });

  expect(options(args)).toEqual(expect.arrayContaining([...PINNED, 'ClearAllForwardings=yes']));
  expect(args).not.toContain('-L');
  expect(args.at(-2)).toBe('atlas');
  expect(args.at(-1)).toStartWith("sh -c '");
});

test("ssh gets the owner's home and name and a system PATH, and nothing else", () => {
  expect(
    sshEnvironment({
      HOME: '/home/chell',
      USER: 'chell',
      SSH_AUTH_SOCK: '/tmp/agent.sock',
      PATH: '/owner/bin:/usr/bin',
      GITHUB_TOKEN: 'secret',
      LD_PRELOAD: '/x.so',
    }),
  ).toEqual({ HOME: '/home/chell', USER: 'chell', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' });
});
