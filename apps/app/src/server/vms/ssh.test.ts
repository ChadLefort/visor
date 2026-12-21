import { describe, expect, test } from 'bun:test';

import { vmSshCommand } from './ssh';

describe('vmSshCommand', () => {
  test('builds an exec ssh command pointing at devvm ssh_config', () => {
    const command = vmSshCommand('test-chambers-vm');

    expect(command).toContain('exec ssh -F ');
    expect(command).toContain('devvm/ssh_config');
    expect(command).toContain("'test-chambers-vm'");
  });

  test('shell-quotes the vm alias safely', () => {
    const command = vmSshCommand("vm'with'quotes");

    expect(command).toContain(String.raw`'vm'\''with'\''quotes'`);
  });
});
