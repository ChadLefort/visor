import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { visorPortsFreed } from './ports';

afterEach(() => {
  mock.restore();
});

const netstat = (...rows: string[]) =>
  [
    '',
    'Active Connections',
    '',
    '  Proto  Local Address          Foreign Address        State',
    '  TCP    127.0.0.1:62786        127.0.0.1:3141         ESTABLISHED',
    '  TCP    127.0.0.1:13141        127.0.0.1:50000        TIME_WAIT',
    ...rows,
    '',
  ].join('\r\n');

test('waits for what is left of connections to Visor’s ports, not for ones to a Visor in WSL', async () => {
  spyOn(Bun, 'sleep').mockResolvedValue(undefined);

  const answers = [
    netstat('  TCP    127.0.0.1:3141         127.0.0.1:62786        FIN_WAIT_2'),
    netstat('  TCP    [::1]:3141             [::1]:62786            WARTEND'),
    netstat('  TCP    192.168.1.20:3140      192.168.1.9:50000      TIME_WAIT'),
    netstat(),
  ];

  await visorPortsFreed(new AbortController().signal, async () => answers.shift() ?? 'too many');
  expect(answers).toEqual([]);
});
