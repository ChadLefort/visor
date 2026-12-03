import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { TERMINAL_CHAT_COMMANDS } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatHarness } from '@visor/shared/terminal/terminal-chat';
import { CHAT_HARNESS_IDS } from '@visor/shared/terminal/terminals';
import { z } from 'zod';

type Read = () => Promise<Set<string> | string>;

const PiCommandsSchema = z.object({
  BUILTIN_SLASH_COMMANDS: z.array(z.object({ name: z.string() })),
});

const installed = (command: string) => {
  const found = Bun.which(command);

  return found ? realpathSync(found) : undefined;
};

const matches = (text: string, pattern: RegExp) =>
  new Set([...text.matchAll(pattern)].flatMap((match) => match.slice(1).filter(Boolean)));

const kebab = (name: string) => name.replaceAll(/(?<=[a-z0-9])([A-Z])/g, '-$1').toLowerCase();

const codexNames = (source: string) => {
  const block = /pub enum SlashCommand \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  const names = new Set<string>();
  let named: string | undefined;

  for (const line of block.split('\n').map((text) => text.trim())) {
    const attribute = /to_string = "([^"]+)"/.exec(line) ?? /serialize = "([^"]+)"/.exec(line);
    const variant = /^([A-Z]\w*),$/.exec(line);

    if (attribute) named = attribute[1];

    if (variant) {
      names.add(named ?? kebab(variant[1] ?? ''));
      named = undefined;
    }
  }

  return names;
};

const READERS: Record<TerminalChatHarness, Read> = {
  claude: async () => {
    const binary = installed('claude');

    if (!binary) return 'claude is not installed';

    const text = await Bun.file(binary).text();

    return matches(
      text,
      /type:"(?:local|local-jsx|prompt)",name:"([a-z][a-z0-9-]*)"|name:"([a-z][a-z0-9-]*)",aliases:\[[^\]]*\],argumentHint|pluginCommand:"([a-z][a-z0-9-]*)"/g,
    );
  },
  pi: async () => {
    const cli = installed('pi');

    if (!cli) return 'pi is not installed';

    const root = join(dirname(cli), '..', '..');

    const { BUILTIN_SLASH_COMMANDS } = PiCommandsSchema.parse(
      await import(join(root, 'dist/core/slash-commands.js')),
    );

    return new Set(BUILTIN_SLASH_COMMANDS.map(({ name }) => name));
  },
  codex: async () => {
    const binary = installed('codex');

    if (!binary) return 'codex is not installed';

    const version = /\d+\.\d+\.\d+/.exec(await Bun.$`${binary} --version`.text())?.[0];
    const url = `https://raw.githubusercontent.com/openai/codex/rust-v${version}/codex-rs/tui/src/slash_command.rs`;
    const response = await fetch(url);

    return response.ok ? codexNames(await response.text()) : `${url} answered ${response.status}`;
  },
  opencode: async () => {
    const binary = installed('opencode');

    if (!binary) return 'opencode is not installed';

    const text = await Bun.file(binary).text();

    return matches(
      text,
      /slash:\{name:"([a-z][a-z0-9-]*)"(?:,aliases:\["([a-z-]+)"(?:,"([a-z-]+)")?)?/g,
    );
  },
  antigravity: async () => 'Antigravity publishes no command list',
};

let stale = false;

for (const harness of CHAT_HARNESS_IDS) {
  const theirs = await READERS[harness]();
  const ours = TERMINAL_CHAT_COMMANDS[harness].menu.map(({ name }) => name);

  if (typeof theirs === 'string') {
    console.log(`${harness}: skipped, ${theirs}`);

    continue;
  }

  const gone = ours.filter((name) => !theirs.has(name));
  const added = [...theirs].filter((name) => !ours.includes(name)).sort();

  stale ||= gone.length > 0;
  console.log(
    `${harness}: ${gone.length ? `gone ${gone.join(', ')}` : 'every listed command is still there'}`,
  );

  if (added.length) console.log(`  not listed: ${added.join(', ')}`);
}

if (stale) process.exit(1);
