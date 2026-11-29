import { beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { completionScript } from '@visor/cli-shared/cli/completion';
import { defineCommand } from 'citty';

const commands = {
  web: defineCommand({
    meta: { description: 'Web Client: dev [port]' },
    args: {
      command: { type: 'positional', required: false, valueHint: 'dev|build|test' },
      env: { type: 'string', valueHint: 'local|qa', description: 'Environment' },
      open: { type: 'boolean', description: 'Open the browser' },
    },
  }),
  wt: defineCommand({
    meta: { description: 'Worktrees' },
    subCommands: {
      remove: defineCommand({
        meta: { description: 'Remove one' },
        args: { name: { type: 'positional' } },
      }),
    },
  }),
  last: defineCommand({ meta: { description: 'Run again' } }),
  'test:unit': defineCommand({ meta: { description: 'Unit tests' } }),
  secret: defineCommand({ meta: { description: 'Hidden', hidden: true } }),
};

describe('completionScript', () => {
  let script = '';

  beforeAll(async () => {
    script = await completionScript('shop', commands);
  });

  it('describes each visible command and escapes descriptions', () => {
    expect(script).toContain(String.raw`'web:Web Client\: dev \[port\]'`);
    expect(script).toContain("'wt:Worktrees'");
    expect(script).toContain(String.raw`'test\:unit:Unit tests'`);
    expect(script).not.toContain("'secret:");
  });

  it('completes positional and flag choices, and nests subcommands', () => {
    expect(script).toContain("'1:command:(dev build test)'");
    expect(script).toContain("'--env=[Environment]:env:(local qa)'");
    expect(script).toContain("'--open[Open the browser]'");
    expect(script).toContain("'remove') _shop_wt_remove ;;");
    expect(script).toContain("_shop_last() {\n  _message 'no arguments'\n}");
  });

  it('is valid zsh', () => {
    const directory = mkdtempSync(join(tmpdir(), 'completion-'));

    try {
      writeFileSync(join(directory, '_shop'), script);
      expect(() => execFileSync('zsh', ['-n', join(directory, '_shop')])).not.toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
