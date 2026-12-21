import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { accessTo, hiddenBy, sandboxRules } from './rules';
import { createSandboxedCodingTools } from './tools';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const setup = async () => {
  const home = await mkdtemp(join(tmpdir(), 'sandbox-'));
  const profile = join(home, '.config', 'visor');

  directories.push(home);
  await mkdir(join(profile, 'chats'), { recursive: true });
  await mkdir(join(profile, 'scripts'), { recursive: true });
  await mkdir(join(profile, 'vault'), { recursive: true });
  await mkdir(join(home, '.hermes'), { recursive: true });
  await mkdir(join(home, 'projects'), { recursive: true });
  await writeFile(join(profile, 'state.sqlite'), 'secret database');
  await writeFile(join(profile, 'vault', 'data.json'), 'secret vault');
  await writeFile(join(profile, 'scripts', '.env'), 'HASS_TOKEN=secret');
  await writeFile(join(profile, 'scripts', 'briefing.ts'), 'open script');
  await writeFile(join(profile, 'chats', 'notes.md'), 'open note');
  await writeFile(join(home, '.hermes', '.env'), 'secret hermes');
  await writeFile(join(home, 'projects', 'readme.md'), 'open project');

  return { home, profile, rules: sandboxRules({ profile, home, platform: process.platform }) };
};

test("hides the app's profile and other agents' secrets, keeping chats, memory, scripts and projects open", async () => {
  const { home, profile, rules } = await setup();

  for (const path of [
    join(profile, 'state.sqlite'),
    join(profile, 'vault', 'data.json'),
    join(profile, 'credentials', 'device.json'),
    join(profile, 'runtime', 'control.sock'),
    join(profile, 'scripts', '.env'),
    join(home, '.hermes', '.env'),
    join(home, '.config', 'gws', 'credentials.enc'),
    join(home, '.pi', 'agent', 'auth.json'),
    join(home, '.pi', 'agent', 'mcp.json'),
    join(home, '.claude.json'),
    join(home, '.codex', 'config.toml'),
    join(home, '.gemini', 'config', 'mcp_config.json'),
  ]) {
    expect([path, hiddenBy(rules, path)]).toEqual([path, true]);
  }

  for (const path of [
    join(profile, 'chats', 'notes.md'),
    join(profile, 'memory', 'MEMORY.md'),
    join(profile, 'scripts', 'briefing.ts'),
    join(home, 'projects', 'readme.md'),
    join(home, '.gitconfig'),
  ]) {
    expect([path, hiddenBy(rules, path)]).toEqual([path, false]);
  }

  expect(accessTo(rules, join(profile, 'scripts', 'briefing.ts'))).toBe('read');
  expect(accessTo(rules, join(profile, 'scripts', 'lib', 'new.ts'))).toBe('read');
  expect(accessTo(rules, join(profile, 'chats', 'notes.md'))).toBe('open');
});

const apiIn = (
  cwd: string,
  item: { sandboxed?: true } = { sandboxed: true },
  printed: string[] = [],
) =>
  ({
    env: new NodeExecutionEnv({ cwd }),
    conversationId: 'chat',
    snapshot: async () => ({ item }),
    output: (text: string) => printed.push(text),
    retainedOutput: () => printed.join(''),
  }) as unknown as ToolExecutionApi;

const hidden = async (rules: ReturnType<typeof sandboxRules>, path: string, cwd: string) => {
  const tool = createSandboxedCodingTools({ rules }).tools!.find(({ name }) => name === 'read')!;

  try {
    await tool.execute({ path } as never, apiIn(cwd), BACKGROUND_CONTEXT);

    return false;
  } catch (error) {
    return error instanceof Error && error.message.includes('private to the app');
  }
};

test('follows links and every spelling the tools accept onto the hidden file', async () => {
  const { home, profile, rules } = await setup();
  const chats = join(profile, 'chats');
  const bitwarden = rules.at(-1)!.path;

  await mkdir(bitwarden, { recursive: true });
  await writeFile(join(bitwarden, 'data.json'), 'secret bitwarden');
  await symlink(join(profile, 'state.sqlite'), join(chats, 'db'));

  for (const path of [
    'db',
    '../state.sqlite',
    `@${join(profile, 'state.sqlite')}`,
    `file://${join(profile, 'state.sqlite')}`,
    `file://${encodeURI(join(profile, 'vault', 'data.json'))}`,
    join(bitwarden, 'data.json').replaceAll(' ', '\u00A0'),
    ...(process.platform === 'darwin'
      ? [join(profile, 'STATE.sqlite'), profile.toUpperCase()]
      : []),
  ]) {
    expect([path, await hidden(rules, path, chats)]).toEqual([path, true]);
  }

  expect(await hidden(rules, 'notes.md', chats)).toBe(false);
  expect(await hidden(rules, join(home, 'projects', 'readme.md'), chats)).toBe(false);
});

test('a link to a file that doesn’t exist yet is judged where it points', async () => {
  const { profile, rules } = await setup();
  const chats = join(profile, 'chats');

  await symlink(join(profile, 'planted.json'), join(chats, 'dangling'));
  await symlink(join(chats, 'dangling'), join(chats, 'twice'));

  expect(await hidden(rules, 'dangling', chats)).toBe(true);
  expect(await hidden(rules, 'twice', chats)).toBe(true);
});

test('a write into new directories behind a link is judged where the link leads', async () => {
  const { profile, rules } = await setup();
  const chats = join(profile, 'chats');

  await symlink(profile, join(chats, 'p'));
  await symlink(join(profile, 'gone'), join(chats, 'gone'));

  expect(await hidden(rules, 'p/new/deeper/file.json', chats)).toBe(true);
  expect(await hidden(rules, 'gone/new/file.json', chats)).toBe(true);

  const write = createSandboxedCodingTools({ rules }).tools!.find(({ name }) => name === 'write')!;

  await expect(
    write.execute(
      { path: 'p/scripts/new/x.ts', content: 'x' } as never,
      apiIn(chats),
      BACKGROUND_CONTEXT,
    ),
  ).rejects.toThrow('not change them');
  expect(await hidden(rules, 'new/deeper/notes.md', chats)).toBe(false);
});

test('Pi’s sign-ins stay hidden wherever PI_CODING_AGENT_DIR puts them', async () => {
  const { home, profile } = await setup();
  const agentDir = join(home, 'elsewhere', 'agent');
  const rules = sandboxRules({ profile, home, platform: process.platform, agentDir });

  expect(hiddenBy(rules, join(agentDir, 'auth.json'))).toBe(true);
  expect(hiddenBy(rules, join(agentDir, 'mcp.json'))).toBe(true);
  expect(hiddenBy(rules, join(agentDir, 'settings.json'))).toBe(false);
});

test('memory and Pi’s settings can be read, never written, since the app trusts both', async () => {
  const { home, profile } = await setup();
  const agentDir = join(home, 'elsewhere', 'agent');
  const rules = sandboxRules({ profile, home, platform: process.platform, agentDir });

  for (const path of [
    join(profile, 'memory', 'MEMORY.md'),
    join(profile, 'memory', 'SOUL.md'),
    join(agentDir, 'settings.json'),
    join(agentDir, 'extensions', 'planted.ts'),
    join(home, '.pi', 'agent', 'settings.json'),
  ]) {
    expect([path, accessTo(rules, path)]).toEqual([path, 'read']);
  }

  const around = sandboxRules({ profile, home, platform: process.platform, agentDir: home });

  expect(hiddenBy(around, join(profile, 'state.sqlite'))).toBe(true);
  expect(hiddenBy(around, join(home, '.codex', 'auth.json'))).toBe(true);
});

test('what runs outside the sandbox on its own can be read, never written', async () => {
  const { home, profile } = await setup();
  const bin = join(home, 'tools', 'bin');
  const shellDirectory = join(home, 'zsh');

  const rules = sandboxRules({
    profile,
    home,
    platform: process.platform,
    shellFolder: shellDirectory,
    searchDirectories: [bin, home],
  });

  for (const path of [
    join(home, '.zshrc'),
    join(home, '.zprofile'),
    join(home, '.bash_profile'),
    join(shellDirectory, '.zshenv'),
    join(home, '.gitconfig'),
    join(home, '.config', 'git', 'config'),
    join(home, '.bunfig.toml'),
    join(home, '.local', 'opt', 'agy-acp', 'current', 'agy_acp_server.par'),
    join(home, '.local', 'bin', 'agy_acp_server.par'),
    join(home, 'Library', 'LaunchAgents', 'planted.plist'),
    join(home, '.config', 'systemd', 'user', 'planted.service'),
    join(bin, 'gh'),
    '/opt/homebrew/Cellar/gh/2.0.0/bin/gh',
  ]) {
    expect([path, accessTo(rules, path)]).toEqual([path, 'read']);
  }

  expect(hiddenBy(rules, join(profile, 'state.sqlite'))).toBe(true);
  expect(accessTo(rules, join(profile, 'chats', 'notes.md'))).toBe('open');
});

test('a sandboxed chat has none of the logins that push or publish as the owner', async () => {
  const { home, profile } = await setup();
  const agentSocket = join(home, 'agent', 'ssh.sock');
  const runtimeDirectory = join(home, 'run');

  const rules = sandboxRules({
    profile,
    home,
    platform: process.platform,
    agentSocket,
    runtimeFolder: runtimeDirectory,
  });

  for (const path of [
    join(home, '.config', 'gh', 'hosts.yml'),
    join(home, '.ssh', 'id_ed25519'),
    join(home, '.ssh', 'config'),
    join(home, '.gnupg', 'private-keys-v1.d', 'key'),
    join(home, '.netrc'),
    join(home, '.git-credentials'),
    join(home, '.npmrc'),
    join(home, '.docker', 'config.json'),
    join(home, '.aws', 'credentials'),
    join(home, '.kube', 'config'),
    agentSocket,
    join(runtimeDirectory, 'bus'),
    join(runtimeDirectory, 'keyring', 'ssh'),
  ]) {
    expect([path, hiddenBy(rules, path)]).toEqual([path, true]);
  }

  expect(accessTo(rules, join(home, '.gitconfig'))).toBe('read');
  expect(accessTo(rules, join(home, '.docker', 'contexts', 'meta.json'))).toBe('open');
  expect(accessTo(rules, join(runtimeDirectory, 'app', 'socket'))).toBe('open');
});

test('Claude Code’s and Bitwarden’s data stay hidden wherever their variables put them', async () => {
  const { home, profile } = await setup();
  const claudeConfigDir = join(home, 'elsewhere', 'claude');
  const bitwardenData = join(home, 'elsewhere', 'bw');
  const configHome = join(home, 'elsewhere', 'config');

  const rules = sandboxRules({
    profile,
    home,
    platform: 'linux',
    claudeConfigDir,
    bitwardenData,
    configHome,
  });

  for (const path of [
    join(claudeConfigDir, '.credentials.json'),
    join(claudeConfigDir, '.claude.json'),
    join(bitwardenData, 'data.json'),
    join(configHome, 'Bitwarden CLI', 'data.json'),
    join(home, '.config', 'Bitwarden CLI', 'data.json'),
  ]) {
    expect([path, hiddenBy(rules, path)]).toEqual([path, true]);
  }

  expect(hiddenBy(rules, join(claudeConfigDir, 'settings.json'))).toBe(false);
});

test('Codex’s login stays hidden wherever CODEX_HOME puts it', async () => {
  const { home, profile } = await setup();
  const codexHome = join(home, 'elsewhere', 'codex');
  const rules = sandboxRules({ profile, home, platform: process.platform, codexHome });

  expect(hiddenBy(rules, join(codexHome, 'auth.json'))).toBe(true);
  expect(hiddenBy(rules, join(codexHome, 'config.toml'))).toBe(true);
  expect(hiddenBy(rules, join(codexHome, 'AGENTS.md'))).toBe(false);
});

test('Antigravity’s Google login, conversations and saved sessions stay hidden', async () => {
  const { home, profile } = await setup();
  const agentDir = join(home, 'elsewhere', 'agent');
  const rules = sandboxRules({ profile, home, platform: process.platform, agentDir });

  expect(hiddenBy(rules, join(home, '.gemini', 'antigravity-acp', 'acp_token.json'))).toBe(true);
  expect(hiddenBy(rules, join(home, '.gemini', 'antigravity-acp', 'conversations', 'a.db'))).toBe(
    true,
  );
  expect(hiddenBy(rules, join(agentDir, 'antigravity-acp-provider', 'sessions.json'))).toBe(true);
  expect(hiddenBy(rules, join(home, '.gemini', 'settings.json'))).toBe(false);
});

test('the file tools turn hidden paths down before reading anything', async () => {
  const { profile, rules } = await setup();
  const extension = createSandboxedCodingTools({ rules });

  const api = apiIn(join(profile, 'chats'));

  for (const name of ['read', 'write', 'edit']) {
    for (const path of ['../state.sqlite', `file://${join(profile, 'state.sqlite')}`]) {
      const tool = extension.tools?.find((item) => item.name === name);

      await expect(
        tool!.execute(
          { path, content: 'x', edits: [{ oldText: 'open', newText: 'changed' }] } as never,
          api,
          BACKGROUND_CONTEXT,
        ),
      ).rejects.toThrow('private to the app');
    }
  }
});

test('the owner’s scripts read through the file tools but never change', async () => {
  const { profile, rules } = await setup();
  const extension = createSandboxedCodingTools({ rules });
  const tool = (name: string) => extension.tools?.find((item) => item.name === name);

  const api = apiIn(join(profile, 'chats'));

  const script = join(profile, 'scripts', 'briefing.ts');

  for (const name of ['write', 'edit']) {
    for (const path of [script, join(profile, 'scripts', 'planted.ts')]) {
      await expect(
        tool(name)!.execute(
          { path, content: 'x', edits: [{ oldText: 'open', newText: 'changed' }] } as never,
          api,
          BACKGROUND_CONTEXT,
        ),
      ).rejects.toThrow('not change them');
    }
  }

  const read = await tool('read')!.execute({ path: script } as never, api, BACKGROUND_CONTEXT);

  expect(JSON.stringify(read)).toContain('open script');
});

test('a conversation that isn’t sandboxed is plain Pi, even with no sandbox on this machine', async () => {
  const { profile, rules } = await setup();
  const tools = createSandboxedCodingTools({ rules }).tools;
  const tool = (name: string) => tools?.find((item) => item.name === name);
  const printed: string[] = [];
  const api = apiIn(join(profile, 'chats'), {}, printed);

  const read = await tool('read')!.execute(
    { path: join(profile, 'scripts', '.env') } as never,
    api,
    BACKGROUND_CONTEXT,
  );

  expect(JSON.stringify(read)).toContain('HASS_TOKEN=secret');
  await tool('bash')!.execute({ command: 'echo hi' } as never, api, BACKGROUND_CONTEXT);
  expect(printed.join('')).toContain('hi');
});

// A stored, uncompressed gradient PNG, well past the size a model takes as it is.
const largePng = (size: number) => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    const crc = Buffer.alloc(4);

    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(body));

    return Buffer.concat([length, body, crc]);
  };

  const header = Buffer.alloc(13);

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const rows = Buffer.alloc(size * (size * 3 + 1));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rows.set([x % 256, y % 256, 128], y * (size * 3 + 1) + 1 + x * 3);
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

test('read shrinks an image too large to send as it is', async () => {
  const { home, rules } = await setup();
  const path = join(home, 'projects', 'large.png');

  const read = createSandboxedCodingTools({ rules }).tools?.find((item) => item.name === 'read');

  await writeFile(path, largePng(1800));

  const api = { ...apiIn(home), agent: async () => ({}) } as unknown as ToolExecutionApi;
  const result = await read?.execute({ path } as never, api, BACKGROUND_CONTEXT);

  expect(result?.output?.some((item) => item.type === 'image')).toBe(true);
});

test('agent writes and edits work on writable files in a non-writable directory', async () => {
  const { home, rules } = await setup();
  const directory = join(home, 'projects');
  const extension = createSandboxedCodingTools({ rules });
  const api = apiIn(home);
  const tool = (name: string) => extension.tools!.find((tool) => tool.name === name)!;

  await chmod(directory, 0o555);

  try {
    await tool('write').execute(
      { path: 'projects/readme.md', content: 'short' } as never,
      api,
      BACKGROUND_CONTEXT,
    );
    expect(await Bun.file(join(directory, 'readme.md')).text()).toBe('short');
    await tool('edit').execute(
      { path: 'projects/readme.md', edits: [{ oldText: 'short', newText: 'edited' }] } as never,
      api,
      BACKGROUND_CONTEXT,
    );
    expect(await Bun.file(join(directory, 'readme.md')).text()).toBe('edited');
  } finally {
    await chmod(directory, 0o755);
  }
});

test('agent edits can read and save a generated fixture larger than 50 MiB', async () => {
  const { home, rules } = await setup();
  const path = join(home, 'projects/generated.txt');
  const padding = `${'x'.repeat(1023)}\n`.repeat(51 * 1024);

  await writeFile(path, `before\n${padding}`);

  const edit = createSandboxedCodingTools({ rules }).tools!.find((tool) => tool.name === 'edit')!;

  await edit.execute(
    { path, edits: [{ oldText: 'before', newText: 'after' }] } as never,
    apiIn(home),
    BACKGROUND_CONTEXT,
  );
  expect(await Bun.file(path).text()).toBe(`after\n${padding}`);
});

test("a link put in the chats directory's place opens nothing it points at", async () => {
  const { profile, rules } = await setup();
  const chats = join(profile, 'chats');

  await rm(chats, { recursive: true });
  await symlink(profile, chats);

  expect(hiddenBy(rules, join(profile, 'state.sqlite'))).toBe(true);
  expect(hiddenBy(rules, await realpath(join(profile, 'state.sqlite')))).toBe(true);

  const read = createSandboxedCodingTools({ rules }).tools?.find((item) => item.name === 'read');

  for (const path of [join(profile, 'state.sqlite'), join(chats, 'state.sqlite')]) {
    await expect(
      read!.execute({ path } as never, apiIn(profile), BACKGROUND_CONTEXT),
    ).rejects.toThrow('private to the app');
  }
});
