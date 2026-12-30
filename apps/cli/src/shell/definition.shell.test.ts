import { afterEach, describe, expect, it } from 'bun:test';

import { TERMINAL_WORDMARK } from '@visor/brand/wordmark';
import { COMPACT_HEIGHT, COMPACT_WIDTH } from '@visor/cli-shared/app/layout';
import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import { portFixture, toolsFixture } from '@visor/cli-shared/features/tools/client.fixture';
import { queryClient } from '@visor/cli-shared/query-client';
import { currentColors } from '@visor/cli-shared/theme/colors';

import { definition } from '~/definition';

import { GITHUB, seedHome, USAGE } from './shell.fixture';

const hex = currentColors();

const MENU_HINT = 'Needs you, worktrees, usage';

const railRow = (label: string, key: string) => new RegExp(`${label}\\s+${key}\\s+│`);

const TOOLS_ROW = railRow('Tools', 't');

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const open = async (options: Omit<Parameters<typeof openShell>[0], 'definition'> = {}) => {
  seedHome(queryClient);

  const page = await openShell({
    definition,
    github: GITHUB,
    usage: usageFixture(() => USAGE),
    tools: toolsFixture({ ports: [portFixture(5173)] }).tools,
    height: 30,
    ...options,
  });

  cleanups.push(page.leave);

  return {
    ...page,
    frameWith: (text: string) => page.until((frame) => frame.includes(text) && frame),
    railOpens: () => page.until((frame) => TOOLS_ROW.test(frame)),
    railFolds: () => page.until((frame) => !TOOLS_ROW.test(frame) && frame),
    toRail: () => page.press('h', { ctrl: true }),
  };
};

describe('visor shell', () => {
  it.each([COMPACT_WIDTH + 40, COMPACT_WIDTH - 20])(
    'keeps a blank line between usage bars, and more between providers, at %i columns',
    async (width) => {
      const page = await open({ width, height: 36 });

      await page.press('a');

      const frame = await page.frameWith('Premium requests');
      const lines = frame.split('\n').map((line) => line.split('│').at(-1)?.trim() ?? '');
      const codex = lines.findIndex((line) => /^\W*Codex$/.test(line));
      const copilot = lines.findIndex((line) => /^\W*GitHub Copilot$/.test(line));
      const rows = lines.slice(codex, copilot).map(Boolean);

      expect(codex).toBeGreaterThan(0);
      expect(rows).toEqual([true, false, true, false, true, false, false]);
      expect(frame).toContain(TERMINAL_WORDMARK);
    },
  );

  it('shows the rail beside Home at the breakpoint', async () => {
    const page = await open({ width: COMPACT_WIDTH });
    const rail = await page.frameWith('Merge PR');
    const lines = rail.split('\n');

    expect(lines[lines.findIndex((line) => line.includes(TERMINAL_WORDMARK)) + 1]).toContain('┬');
    expect(rail).toMatch(railRow('Worktrees', 'w'));
    expect(rail).not.toContain(MENU_HINT);
  });

  it('shows a menu one column under the breakpoint, and Home once it is chosen', async () => {
    const page = await open({ width: COMPACT_WIDTH - 1 });
    const menu = await page.frameWith(MENU_HINT);

    expect(menu).toContain(TERMINAL_WORDMARK);
    expect(menu).not.toContain('Merge PR');
    await page.enter();
    expect(await page.frameWith('Merge PR')).not.toContain(MENU_HINT);
  });

  it('shows the menu one row under the breakpoint', async () => {
    const page = await open({ height: COMPACT_HEIGHT - 1 });

    expect(await page.frameWith(MENU_HINT)).toContain(TERMINAL_WORDMARK);
  });

  it('lights a section only while the rail has the keys, leaving a quiet marker after', async () => {
    const page = await open();

    await page.seesIn(hex.primary, 'Home');
    await page.enter();
    await page.seesIn(hex.border, '▎');
  });

  it("lists its sections, and Needs you without Jira's handoffs when it has none", async () => {
    const page = await open();
    const frame = await page.frameWith('portals#88');

    for (const label of ['Start', 'Jira', 'Deploy']) expect(frame).not.toContain(label);

    for (const label of ['GitHub', 'Worktrees', 'AI usage', 'Tools', 'Codex', 'Claude Code']) {
      expect(frame).toContain(label);
    }
  });

  it('moves between the rail and the pane, and opens a section by its key', async () => {
    const page = await open();

    await page.press('t');
    await page.sees('Free port');
    await page.press('j');
    await page.gone('Free port');
    await page.sees('Upgrade a package');
    await page.toRail();
    await page.press('k');
    await page.sees('Limit to watch');
    await page.press('j');
    await page.sees('Free port');
    await page.enter();
    await page.press('j');
    await page.gone('Free port');
  });

  it('labels the rail while it has the keys, and shows only its icons once a section does', async () => {
    const page = await open();

    await page.railOpens();
    await page.enter();
    expect(await page.railFolds()).toContain('Needs you');
    await page.toRail();
    await page.railOpens();
    await page.press('t');
    await page.sees('Upgrade a package');
    await page.railFolds();
    await page.toRail();
    await page.railOpens();
    await page.enter();
    expect(await page.railFolds()).toContain('┬');
  });

  it('h on Home backs out to the rail, wherever its selection is', async () => {
    const page = await open();

    await page.sees('portals#88');
    await page.enter();
    await page.press('j');
    await page.railFolds();
    await page.press('h');
    await page.railOpens();
  });

  it('shows a view a command opens on its own, without the rail', async () => {
    const page = await open({ width: 120, height: 36, initialView: { name: 'ai-usage' } });
    const usage = await page.frameWith('Codex');

    expect(usage).toContain(TERMINAL_WORDMARK);
    expect(usage).not.toMatch(railRow('AI usage', 'a'));
    expect(usage).not.toContain('Needs you');
    await page.toRail();

    const after = await page.frame();

    expect(after).toContain('Codex');
    expect(after).not.toMatch(railRow('AI usage', 'a'));
    expect(after).not.toContain(MENU_HINT);
  });
});
