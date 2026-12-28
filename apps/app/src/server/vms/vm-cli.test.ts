import { expect, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';

import { captureLogs } from '~/server/logging/logging.fixture';

import { actOnVm, listVms } from './vm-cli';

const { lines, logAt } = captureLogs();

test('nothing runs to list the VMs while devvm isn’t installed', async () => {
  using _which = spyOn(Bun, 'which').mockReturnValue(null);
  using spawned = spyOn(Bun, 'spawn');

  await expect(listVms()).rejects.toThrow(DEVVM_MISSING);
  expect(spawned).not.toHaveBeenCalled();
});

test('what devvm warns about when a command succeeds goes to the log, without secrets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vm-cli-'));
  const binary = join(root, 'visor');
  const named = process.env.VISOR_CLI_PATH;

  await Bun.write(
    binary,
    `#!/bin/sh
cat > /dev/null
echo 'devvm: The disk is nearly full. token=abcdef123456' >&2
echo '{"ok":true,"result":{"stopped":true}}'
`,
  );
  await chmod(binary, 0o755);
  process.env.VISOR_CLI_PATH = binary;

  try {
    await logAt('warning');
    expect(await actOnVm('stop', '/code/shop')).toEqual({ stopped: true });
  } finally {
    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;

    await rm(root, { recursive: true });
  }

  expect(lines.join('\n')).toContain('The disk is nearly full.');
  expect(lines.join('\n')).not.toContain('abcdef123456');
});
