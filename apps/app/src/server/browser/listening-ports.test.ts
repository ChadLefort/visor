import { expect, test } from 'bun:test';

import { listeningPorts } from './listening-ports';

test('reads local listening ports from lsof, skipping Visor’s own and other addresses', () => {
  const output = [
    'p100',
    'cnode',
    'n127.0.0.1:5173',
    'n[::1]:5173',
    'p200',
    'cbun',
    'n*:3141',
    'n*:4000',
    'p300',
    'cpostgres',
    'n10.0.1.5:5432',
    'p400',
    'claunchd',
    'n*:22',
    'p500',
    'cControlCenter',
    'n*:5000',
    'p600',
    'cmata',
    'n127.0.0.1:49182',
  ].join('\n');

  expect(listeningPorts(output)).toEqual([
    { port: 5173, command: 'node', host: '127.0.0.1' },
    { port: 4000, command: 'bun', host: '127.0.0.1' },
  ]);
  expect(listeningPorts('p1\ncnode\nn[::1]:5173')).toEqual([
    { port: 5173, command: 'node', host: '[::1]' },
  ]);
});
