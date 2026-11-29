import { describe, expect, it } from 'bun:test';

import { TERMINAL_WORDMARK } from '@visor/brand/wordmark';
import { COMPACT_HEIGHT, COMPACT_WIDTH } from '@visor/cli-shared/app/layout';
import { currentColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { renderShell, renderShellRuns } from './shell-harness.fixture';

const hex = currentColors();

// These drive the real OpenTUI renderer in a Bun subprocess; Home's data comes from fixtures.
const TIMEOUT_MS = 30_000;

const MENU_HINT = 'Needs you, worktrees, usage';

// A rail row with its label and key, then the divider beside the pane.
const railRow = (label: string, key: string) => new RegExp(`${label}\\s+${key}\\s+│`);

type Runs = { text: string; fg: string }[][];

// The color of the first run holding `text`, on the row that also holds `row`.
const colorOf = (runs: Runs | undefined, row: string, text: string) =>
  runs
    ?.find((line) =>
      line
        .map((run) => run.text)
        .join('')
        .includes(row),
    )
    ?.find((run) => run.text.includes(text))?.fg;

// A provider's heading: its name alone in the pane, after its icon and any rail beside it.
const providerRow = (line: string, name: string) =>
  new RegExp(`^\\W*${name}\\s*$`).test(line.split('│').at(-1) ?? '');

const focusedRow = (frame: string) =>
  frame.split('\n').find((line) => line.includes(`${icons.arrow} `)) ?? '';

// The UI never calls itself by its old name.
const neutral = (frame: string) => {
  expect(frame).not.toMatch(/\bpid\b/);
};

describe('visor shell', () => {
  for (const width of [200, 120, 60]) {
    for (const direct of [false, true]) {
      it(
        `stacks usage providers with neutral dividers at ${width} columns in ${direct ? 'visor usage' : 'the main view'}`,
        async () => {
          const { frames, runs } = await renderShellRuns({
            width,
            height: 36,
            ...(direct ? { view: { name: 'ai-usage' } as const } : { keys: [{ key: 'a' }] }),
          });

          const frame = frames.at(-1) ?? '';
          const lines = frame.split('\n');

          const codex = lines.findIndex((line) => providerRow(line, 'Codex'));
          const copilot = lines.findIndex((line) => providerRow(line, 'GitHub Copilot'));

          const between = lines.slice(codex + 1, copilot);
          const divider = between.findIndex((line) => line.includes('────'));

          expect(codex).toBeGreaterThan(0);
          expect(copilot).toBeGreaterThan(codex);
          expect(between.some((line) => line.includes('Weekly'))).toBe(true);
          expect(between.filter((line) => line.includes('────'))).toHaveLength(1);
          expect(between[divider - 1]?.replaceAll('│', '').trim()).toBe('');
          expect(between[divider + 1]?.replaceAll('│', '').trim()).toBe('');
          expect(lines[codex]?.indexOf('Codex')).toBe(lines[copilot]?.indexOf('GitHub Copilot'));

          const dividerRuns = runs.at(-1)?.[codex + 1 + divider];

          expect(dividerRuns?.find((run) => run.text.includes('────'))?.fg).toBe(hex.border);
          expect(frame).toContain(TERMINAL_WORDMARK);
        },
        TIMEOUT_MS,
      );
    }
  }

  it(
    'shows the rail beside Home at the breakpoint, and a menu one column under it',
    async () => {
      const [rail = ''] = await renderShell({ width: COMPACT_WIDTH, height: 30 });

      const [menu = '', pane = ''] = await renderShell({
        width: COMPACT_WIDTH - 1,
        height: 30,
        keys: [{ key: 'RETURN' }],
      });

      const [short = ''] = await renderShell({
        width: 100,
        height: COMPACT_HEIGHT - 1,
      });

      const railLines = rail.split('\n');

      // The wordmark's line is the whole header, right over the rule.
      expect(
        railLines[railLines.findIndex((line) => line.includes(TERMINAL_WORDMARK)) + 1],
      ).toContain('┬');
      expect(rail).toMatch(railRow('Worktrees', 'w'));
      expect(rail).toContain('Merge PR');
      expect(rail).not.toContain(MENU_HINT);

      expect(menu).toContain(TERMINAL_WORDMARK);
      expect(menu).toContain(MENU_HINT);
      expect(menu).not.toContain('Merge PR');
      expect(pane).toContain('Merge PR');
      expect(pane).not.toContain(MENU_HINT);

      expect(short).toContain(TERMINAL_WORDMARK);
      expect(short).toContain(MENU_HINT);

      for (const frame of [rail, menu, pane, short]) neutral(frame);
    },
    TIMEOUT_MS,
  );

  it(
    'lights the selection only where keys go, leaving the other a quiet marker',
    async () => {
      const {
        runs: [railFocused, paneFocused],
      } = await renderShellRuns({
        width: 100,
        height: 30,
        keys: [{ key: 'RETURN' }],
      });

      // The rail's Home shares a row with Home's first heading, its first Needs you row with Merge PR.
      expect(colorOf(railFocused, 'Needs you', 'Home')).toBe(hex.primary);
      expect(colorOf(railFocused, 'Merge PR', 'visor#88')).not.toBe(hex.primary);
      expect(colorOf(railFocused, 'Merge PR', icons.arrow)).toBe(hex.muted);

      expect(colorOf(paneFocused, 'Needs you', '▎')).toBe(hex.border);
      expect(colorOf(paneFocused, 'Merge PR', 'visor#88')).toBe(hex.primary);
      expect(colorOf(paneFocused, 'Merge PR', icons.arrow)).toBe(hex.primary);
    },
    TIMEOUT_MS,
  );

  it(
    "lists its sections, and Needs you without Jira's handoffs when it has none",
    async () => {
      const [frame = ''] = await renderShell({ width: 100, height: 30 });

      for (const label of ['Start', 'Jira', 'Deploy']) expect(frame).not.toContain(label);

      // Claude Code's usage row needs macOS or its credentials file, so it isn't checked here.
      for (const label of ['GitHub', 'Worktrees', 'AI usage', 'Tools', 'Codex'])
        expect(frame).toContain(label);

      expect(frame).toContain('visor#88');
      neutral(frame);
    },
    TIMEOUT_MS,
  );

  it(
    'moves between the rail and the pane, and opens a section by its key',
    async () => {
      const [, , paneMove = '', , railMove = '', back = '', , opened = ''] = await renderShell({
        width: 100,
        height: 30,
        keys: [
          { key: 'g' },
          { key: 'j' },
          { key: 'h', ctrl: true },
          { key: 'j' },
          { key: 'k' },
          { key: 'RETURN' },
          { key: 'j' },
        ],
      });

      expect(focusedRow(paneMove)).toContain('Review Requests');
      expect(railMove).toContain('Create worktree');
      // Back on GitHub its menu starts over, and Enter on the rail only moved into the pane.
      expect(focusedRow(back)).toContain('My PRs');
      expect(focusedRow(opened)).toContain('Review Requests');
    },
    TIMEOUT_MS,
  );

  it(
    'labels the rail while it has the keys, and shows only its icons once a section does',
    async () => {
      const [rail = '', home = '', , tools = '', choosing = '', back = '', upgrade = ''] =
        await renderShell({
          width: 100,
          height: 30,
          keys: [
            { key: 'RETURN' },
            { key: 'h', ctrl: true },
            { key: 't' },
            { key: 'h', ctrl: true },
            { key: 'RETURN' },
            { key: 'RETURN' },
          ],
        });

      expect(rail).toMatch(railRow('Tools', 't'));
      expect(home).toContain('Needs you');
      expect(home).not.toMatch(railRow('Tools', 't'));
      expect(tools).toContain('Upgrade a package');
      expect(tools).not.toMatch(railRow('Tools', 't'));
      expect(choosing).toMatch(railRow('Tools', 't'));
      expect(back).not.toMatch(railRow('Tools', 't'));
      expect(upgrade).not.toMatch(railRow('Tools', 't'));
      expect(upgrade).toContain('┬');
    },
    TIMEOUT_MS,
  );

  it(
    'h on Home backs out to the rail, wherever its selection is',
    async () => {
      const [, , moved = '', back = ''] = await renderShell({
        width: 100,
        height: 30,
        keys: [{ key: 'RETURN' }, { key: 'j' }, { key: 'h' }],
      });

      expect(moved).not.toMatch(railRow('Tools', 't'));
      expect(back).toMatch(railRow('Tools', 't'));
    },
    TIMEOUT_MS,
  );

  it(
    'shows a view a command opens on its own, without the rail',
    async () => {
      const [usage = '', afterRailKey = ''] = await renderShell({
        width: 120,
        height: 36,
        view: { name: 'ai-usage' },
        keys: [{ key: 'h', ctrl: true }],
      });

      expect(usage).toContain(TERMINAL_WORDMARK);
      expect(usage).toContain('Codex');
      expect(usage).not.toMatch(railRow('AI usage', 'a'));
      expect(usage).not.toContain('Needs you');
      expect(afterRailKey).not.toMatch(railRow('AI usage', 'a'));
      expect(afterRailKey).not.toContain(MENU_HINT);
      neutral(usage);
    },
    TIMEOUT_MS,
  );
});
