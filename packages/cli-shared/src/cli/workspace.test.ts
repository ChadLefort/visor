import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '../env.fixture';

const runCapture = mock();
const runForeground = mock();

await mock.module('@visor/cli-shared/process/shell', () => ({ runCapture, runForeground }));

const { openVmWorkspace, openWorkspace } = await import('@visor/cli-shared/cli/workspace');

const originalEnv = { ...process.env };
const block = 'block:01a23886-a063-70de-8cbe-33dbf48b9c91';
const created = { window_id: 'window:01a23886-a091-7afc-97ea-465b0a5c0c10', block_ids: [] };

let config: string;
let cdFile: string;

const answerRex = (answer: { exitCode: number; stdout: string }) => {
  runCapture.mockResolvedValue({ ...answer, stderr: '' });
};

const rexCalls = () => runCapture.mock.calls as [string, string[]][];

type Terminal = { block: { label: string; options: Record<string, unknown> } };

type Split = { split: { direction: string; before: Terminal | Split; after: Terminal | Split } };

const terminals = (node: Terminal | Split): Terminal['block'][] =>
  'block' in node
    ? [node.block]
    : [...terminals(node.split.before), ...terminals(node.split.after)];

beforeEach(() => {
  runCapture.mockReset();
  runForeground.mockReset().mockResolvedValue(0);
  config = mkdtempSync(join(tmpdir(), 'workspace-'));
  delete process.env['REX_BLOCK'];
  cdFile = join(config, 'visor-cd.test');
  process.env['VISOR_CD_FILE'] = cdFile;
  spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  restoreEnv(originalEnv);
  mock.restore();
  rmSync(config, { recursive: true, force: true });
});

describe('openWorkspace', () => {
  it('opens one focused Rex tab with nvim, a shell running the start command, and pi', async () => {
    process.env['REX_BLOCK'] = block;

    answerRex({ exitCode: 0, stdout: JSON.stringify(created) });

    await expect(
      openWorkspace('/repo.worktrees/PROJ-1 fix', ['bun', 'run', 'dev:web']),
    ).resolves.toBe('opened');
    expect(rexCalls()).toHaveLength(1);

    const [command, args] = rexCalls()[0] ?? ['', []];

    expect(command).toBe('rex');
    expect(args.slice(0, 5)).toEqual(['api', 'call', '-s', block, 'session.new_window']);

    const sent = JSON.parse(args[5] ?? '{}') as {
      window_label: string;
      focus: boolean;
      layout: Split;
    };

    expect(sent.window_label).toBe('PROJ-1-fix');
    expect(sent.focus).toBe(true);
    expect(
      terminals(sent.layout).map(({ label, options }) => [
        label,
        options.cwd,
        options.initial_input,
      ]),
    ).toEqual([
      ['nvim', '/repo.worktrees/PROJ-1 fix', 'nvim\n'],
      ['shell', '/repo.worktrees/PROJ-1 fix', 'bun run dev:web\n'],
      ['pi', '/repo.worktrees/PROJ-1 fix', 'pi\n'],
    ]);
    expect(existsSync(cdFile)).toBe(false);
  });

  it('leaves the path for the shell wrapper when Rex cannot open the tab', async () => {
    process.env['REX_BLOCK'] = block;

    answerRex({ exitCode: 1, stdout: '' });

    await expect(openWorkspace('/repo.worktrees/PROJ-1')).resolves.toBe('cd');
    expect(readFileSync(cdFile, 'utf8')).toBe('/repo.worktrees/PROJ-1');
  });

  it("leaves the path in the shell wrapper's file for this run outside Rex", async () => {
    answerRex({ exitCode: 0, stdout: JSON.stringify(created) });

    await expect(openWorkspace('/repo.worktrees/PROJ-1')).resolves.toBe('cd');
    expect(runCapture).not.toHaveBeenCalled();
    expect(readFileSync(cdFile, 'utf8')).toBe('/repo.worktrees/PROJ-1');
    expect(existsSync(join(config, 'visor', 'cd-target'))).toBe(false);
  });

  it('writes nothing without the shell wrapper', async () => {
    delete process.env['VISOR_CD_FILE'];
    await expect(openWorkspace('/repo.worktrees/PROJ-1')).resolves.toBe('cd');
    expect(existsSync(cdFile)).toBe(false);
  });
});

describe('openVmWorkspace', () => {
  const shell = ['ssh', '-t', 'shop-vm', '--', "exec sh -c 'cd here'"];

  it("runs the VM's shell in a Rex tab beside nvim, without pi", async () => {
    process.env['REX_BLOCK'] = block;
    answerRex({ exitCode: 0, stdout: JSON.stringify(created) });

    expect(await openVmWorkspace('/repo.worktrees/PROJ-1', shell)).toBe(0);

    const { layout } = JSON.parse(rexCalls()[0]?.[1][5] ?? '{}') as { layout: Split };
    const panes = terminals(layout);

    expect(panes.map(({ label }) => label)).toEqual(['nvim', 'shell']);
    expect(panes[1]?.options.initial_input).toStartWith('ssh -t shop-vm -- ');
    expect(runForeground).not.toHaveBeenCalled();
  });

  it("runs the VM's shell in this terminal outside Rex", async () => {
    expect(await openVmWorkspace('/repo.worktrees/PROJ-1', shell)).toBe(0);
    expect(runForeground).toHaveBeenCalledWith('ssh', shell.slice(1));
    expect(existsSync(cdFile)).toBe(false);
  });
});
