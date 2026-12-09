import { expect, it } from 'bun:test';

import { parseSetupArguments } from './setup-arguments';

it('reads service, hostname and skip flags, and rejects anything else', () => {
  expect(parseSetupArguments([])).toEqual({ service: false, start: true, voice: true });
  expect(
    parseSetupArguments(['--service', '--hostname', 'visor-tower.local', '--no-start']),
  ).toEqual({ service: true, start: false, voice: true, hostname: 'visor-tower.local' });
  expect(parseSetupArguments(['--no-voice', '--help'])).toBe('help');

  for (const args of [
    ['--hostname', 'tower'],
    ['--hostname', 'tower.local'],
    ['--hostname', 'visor.local'],
    ['--hostname'],
    ['--share'],
  ]) {
    expect(() => parseSetupArguments(args)).toThrow('Use --help');
  }
});
