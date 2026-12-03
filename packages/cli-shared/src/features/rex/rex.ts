import { runCapture } from '@visor/cli-shared/process/shell';
import { REX_SHELL_FLAVOR } from '@visor/shared/rex/rex';
import * as z from 'zod/mini';

export type RexRunner = (args: string[]) => Promise<{ exitCode: number; stdout: string }>;

const runRex: RexRunner = (args) => runCapture('rex', args);

type RexTerminal = {
  label: string;
  cwd: string;
  command?: string[];
  input?: string;
  keepOpen?: boolean;
};

type RexBlock = {
  block: { flavor: string; label: string; options: Record<string, unknown> };
};

type RexSplit = {
  split: {
    direction: 'horizontal' | 'vertical';
    before: RexLayout;
    after: RexLayout;
    ratio?: number;
  };
};

export type RexLayout = RexBlock | RexSplit;

const CreatedWindowSchema = z.object({ window_id: z.string() });

export const insideRex = () => Boolean(process.env.REX_BLOCK);

export const rexTerminal = ({ label, cwd, command, input, keepOpen }: RexTerminal): RexBlock => ({
  block: {
    flavor: REX_SHELL_FLAVOR,
    label,
    options: {
      cwd,
      ...(command && { command }),
      ...(input && { initial_input: `${input}\n` }),
      ...(keepOpen && { exit: { on_completion: false } }),
    },
  },
});

export const rexSplit = (
  side: 'right' | 'below',
  before: RexLayout,
  after: RexLayout,
  ratio?: number,
): RexSplit => ({
  split: {
    direction: side === 'right' ? 'horizontal' : 'vertical',
    before,
    after,
    ...(ratio !== undefined && { ratio }),
  },
});

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export const openRexTab = async (label: string, layout: RexLayout, run: RexRunner = runRex) => {
  const block = process.env.REX_BLOCK;

  if (!block) return null;

  const created = await run([
    'api',
    'call',
    '-s',
    block,
    'session.new_window',
    JSON.stringify({ window_label: label, layout, focus: true }),
  ]);

  if (created.exitCode !== 0) return null;

  return z.safeParse(CreatedWindowSchema, json(created.stdout)).data?.window_id ?? null;
};
