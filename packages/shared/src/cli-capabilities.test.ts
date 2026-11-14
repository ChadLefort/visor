import { expect, test } from 'bun:test';

import { CLI_CAPABILITIES_VERSION, offers, readCliCapabilities } from './cli-capabilities';

const cli = { id: 'outside', version: '0.3.0' };

test("reads the capabilities a CLI offers, keeping a newer CLI's well-formed ids apart", () => {
  const read = readCliCapabilities({
    version: CLI_CAPABILITIES_VERSION,
    cli,
    capabilities: ['workspaces', 'deploy', 'teleport', 'Deploy!', 'deploy'],
    // A newer CLI's extra field is an addition, not a new version.
    providers: ['outside'],
  });

  expect(read).toEqual({
    status: 'ready',
    cli,
    capabilities: ['workspaces', 'deploy'],
    others: ['teleport'],
  });
  expect(offers(read, 'deploy')).toBe(true);
  expect(offers(read, 'phone')).toBe(false);
});

test('a CLI on another contract version offers nothing this build reads', () => {
  const read = readCliCapabilities({ version: 2, cli, capabilities: ['deploy'] });

  expect(read).toEqual({ status: 'unsupported', version: 2 });
  expect(offers(read, 'deploy')).toBe(false);
});

test('a newer version reads as unsupported even when it reshapes the rest', () => {
  const read = readCliCapabilities({
    version: 2,
    cli: 'team@0.4.0',
    capabilities: { deploy: { targets: ['prod'] } },
  });

  expect(read).toEqual({ status: 'unsupported', version: 2 });
});

test.each([
  ['no answer', undefined],
  ['an older CLI printing its help', 'Usage: visor <command>'],
  ['a reply without a version', { cli, capabilities: ['deploy'] }],
  ['a list that is not one', { version: 1, cli, capabilities: 'deploy' }],
  ['a malformed CLI id', { version: 1, cli: { id: '../team', version: '1' }, capabilities: [] }],
])('%s reads as a CLI with no probe', (_name, value) => {
  const read = readCliCapabilities(value);

  expect(read).toEqual({ status: 'missing' });
  expect(offers(read, 'workspaces')).toBe(false);
});

test('reads the name a CLI goes by, and drops one that is not a short line of plain text', () => {
  const answer = (name: unknown) =>
    readCliCapabilities({
      version: CLI_CAPABILITIES_VERSION,
      cli: { ...cli, name },
      capabilities: [],
    });

  expect(answer('Acme')).toEqual({
    status: 'ready',
    cli: { ...cli, name: 'Acme' },
    capabilities: [],
    others: [],
  });
  expect(answer('Acme Tools 2')).toMatchObject({ cli: { name: 'Acme Tools 2' } });

  for (const name of [
    '',
    ' Acme',
    'Acme ',
    'Acme  Tools',
    'Acme\nTools',
    'Acme\tTools',
    'Acme‮Tools',
    'a'.repeat(33),
    42,
  ]) {
    const read = answer(name);

    // The rest of the answer still counts.
    expect(read.status).toBe('ready');
    expect(read.status === 'ready' && read.cli.name).toBeFalsy();
  }

  expect(answer('a'.repeat(32))).toMatchObject({ cli: { name: 'a'.repeat(32) } });
  // Markup is only text to it, and the app shows it as text.
  expect(answer('<b>Acme</b>')).toMatchObject({ cli: { name: '<b>Acme</b>' } });
});
