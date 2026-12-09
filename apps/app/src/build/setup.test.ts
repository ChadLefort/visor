import { expect, it } from 'bun:test';

import { parse } from 'plist';

import { launchAgent, parseSetupArguments, systemdUnit } from './setup';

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

it('starts, shares and stops the backend from the checkout with the Bun running setup under systemd', () => {
  const unit = systemdUnit(
    '/home/owner/development/visor',
    'visor-tower.local',
    '/home/owner/.bun/bin/bun',
  );

  expect(unit).toContain('Type=oneshot\nRemainAfterExit=yes');
  expect(unit).toContain('WorkingDirectory=/home/owner/development/visor\n');
  expect(unit).toContain(
    'ExecStart="/home/owner/.bun/bin/bun" src/server/local-backend/cli.ts start',
  );
  expect(unit).toContain('ExecStart=-"/home/owner/.bun/bin/bun"');
  expect(unit).toContain(
    'ExecStop="/home/owner/.bun/bin/bun" src/server/local-backend/cli.ts stop',
  );
  expect(unit).not.toContain('node_modules');
  expect(unit).toContain('share --hostname visor-tower.local');
  expect(unit).toContain('WantedBy=default.target');
});

it('keeps the detached backend alive under launchd and escapes paths', () => {
  const plist = launchAgent(
    '/Users/me/R&D/visor',
    undefined,
    '/Users/me/log',
    '/Users/me/B&B/.bun/bin/bun',
  );

  expect(parse(plist)).toEqual({
    Label: 'dev.visor.backend',
    ProgramArguments: [
      '/bin/sh',
      '-c',
      '"$0" src/server/local-backend/cli.ts start && "$0" src/server/local-backend/cli.ts share',
      '/Users/me/B&B/.bun/bin/bun',
    ],
    WorkingDirectory: '/Users/me/R&D/visor',
    RunAtLoad: true,
    AbandonProcessGroup: true,
    StandardErrorPath: '/Users/me/log',
  });
  expect(plist).not.toContain('R&D');
});
