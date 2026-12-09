import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { deflateSync } from 'node:zlib';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { blockedAddresses } from './profile';
import { accessTo, compileSandboxRules, hiddenBy, sandboxRules } from './rules';
import type { SandboxRule } from './rules';
import { findSandbox, sandboxExecution, withBlocked } from './shell';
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
  const tool = createSandboxedCodingTools({ rules, sandbox: null }).tools!.find(
    ({ name }) => name === 'read',
  )!;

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

  const write = createSandboxedCodingTools({ rules, sandbox: null }).tools!.find(
    ({ name }) => name === 'write',
  )!;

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

test('the addresses kept from the sandbox are the pane’s DevTools, a configured Chrome’s and Visor’s own port', () => {
  expect(blockedAddresses({ port: 4310 })).toEqual(['localhost:9433', '*:4310']);
  expect(blockedAddresses({ port: 4310, chromeEndpoint: 'http://127.0.0.1:9222' })).toEqual([
    'localhost:9433',
    'localhost:9222',
    '*:4310',
  ]);
  expect(
    blockedAddresses({ port: 4310, chromeEndpoint: 'http://chrome.example.com:9222' }),
  ).toEqual(['localhost:9433', '*:9222', '*:4310']);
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
  const extension = createSandboxedCodingTools({ rules, sandbox: null });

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
  const extension = createSandboxedCodingTools({ rules, sandbox: null });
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

test('without a sandbox on the machine, a sandboxed chat’s commands refuse to run rather than run unconfined', async () => {
  const { home, rules } = await setup();

  const bash = createSandboxedCodingTools({ rules, sandbox: null }).tools?.find(
    (item) => item.name === 'bash',
  );

  await expect(
    bash!.execute({ command: 'echo hi' } as never, apiIn(home), BACKGROUND_CONTEXT),
  ).rejects.toThrow('this machine has none');
});

test('a conversation that isn’t sandboxed is plain Pi, even with no sandbox on this machine', async () => {
  const { profile, rules } = await setup();
  const tools = createSandboxedCodingTools({ rules, sandbox: null }).tools;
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

const sandbox = findSandbox() ?? null;

test.if(process.platform === 'darwin')(
  'macOS finds seatbelt, so the sandbox tests below never skip there',
  () => {
    expect(sandbox?.kind).toBe('seatbelt');
  },
);

test.skipIf(!sandbox)(
  "a sandboxed command gets the shell's plain variables but none of the backend's secrets",
  async () => {
    const { home, rules } = await setup();

    const planted = {
      VISOR_PLANTED_API_KEY: 'planted-api-key',
      ANTHROPIC_API_KEY: 'planted-anthropic',
      GH_TOKEN: 'planted-gh',
      VISOR_PLANTED_SECRET: 'planted-secret',
      DB_PASSWORD: 'planted-password',
      LC_PLANTED_TOKEN: 'planted-lc-token',
      VISOR_PLANTED_PLAIN: 'planted-plain',
      VISOR_CLI_PATH: '/planted/visor',
      SSH_AUTH_SOCK: '/planted/agent.sock',
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=/planted/bus',
    };

    const before = { ...process.env };

    Object.assign(process.env, planted, { LC_ALL: 'en_US.UTF-8' });

    try {
      const bash = createSandboxedCodingTools({ rules, sandbox }).tools?.find(
        (item) => item.name === 'bash',
      );

      const printed: string[] = [];

      await bash!.execute(
        // oxlint-disable-next-line visor/comments
        // The sandbox's own profile rides in VISOR_SANDBOX and is longer than a tool's output.
        { command: 'env -u VISOR_SANDBOX printenv' } as never,
        apiIn(home, { sandboxed: true }, printed),
        BACKGROUND_CONTEXT,
      );

      const output = printed.join('');

      expect(output).not.toContain('planted');
      expect(output).toContain(`PATH=${process.env.PATH}`);
      // oxlint-disable-next-line no-restricted-syntax -- Compared with what the sandbox printed, never written to.
      expect(output).toContain(`HOME=${process.env.HOME}`);
      expect(output).toContain('LC_ALL=en_US.UTF-8');
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];

      Object.assign(process.env, before);
    }
  },
);

test.skipIf(!sandbox)("this machine's sandbox keeps a command out of hidden files", async () => {
  const { profile, rules } = await setup();

  const execution = {
    command: [
      `cat ${join(profile, 'state.sqlite')} || echo db-hidden`,
      // The server's own root through /proc, which a shared process list would expose on Linux.
      `cat /proc/${process.pid}/root${join(profile, 'state.sqlite')} || echo proc-hidden`,
      `cat ${join(profile, 'vault', 'data.json')} || echo vault-hidden`,
      `cat ${join(profile, 'scripts', '.env')} || echo env-hidden`,
      `cat ${join(profile, 'chats', 'notes.md')}`,
      `cat ${join(profile, 'scripts', 'briefing.ts')}`,
      `echo written > ${join(profile, 'chats', 'new.md')} && cat ${join(profile, 'chats', 'new.md')}`,
      `echo planted > ${join(profile, 'scripts', 'planted.ts')} || echo scripts-read-only`,
    ].join('; echo; '),
    cwd: join(profile, 'chats'),
    env: {} as Record<string, string>,
    inheritEnv: true,
  };

  sandboxExecution(execution, sandbox!, rules);

  const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
    cwd: execution.cwd,
    env: { ...process.env, ...execution.env },
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const output = await new Response(child.stdout).text();

  await child.exited;
  expect(output).not.toContain('secret');
  expect(output).toContain('open note');
  expect(output).toContain('open script');
  expect(output).toContain('written');
  expect(output).toContain('scripts-read-only');
  expect(existsSync(join(profile, 'scripts', 'planted.ts'))).toBe(false);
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

  const read = createSandboxedCodingTools({ rules, sandbox: null }).tools?.find(
    (item) => item.name === 'read',
  );

  await writeFile(path, largePng(1800));

  const api = { ...apiIn(home), agent: async () => ({}) } as unknown as ToolExecutionApi;
  const result = await read?.execute({ path } as never, api, BACKGROUND_CONTEXT);

  expect(result?.output?.some((item) => item.type === 'image')).toBe(true);
});

test.skipIf(sandbox?.kind !== 'seatbelt')(
  'protects secret paths created after the sandbox policy was compiled',
  async () => {
    const { home, rules } = await setup();
    const secret = join(home, '.codex', 'auth.json');

    const execution = {
      command: `cat '${secret}'`,
      cwd: home,
      env: {} as Record<string, string>,
      inheritEnv: true,
    };

    sandboxExecution(execution, sandbox!, rules);
    await mkdir(join(home, '.codex'));
    await writeFile(secret, 'late-secret');

    const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
      cwd: home,
      env: { ...process.env, ...execution.env },
      stdout: 'pipe',
      stderr: 'ignore',
    });

    const output = await new Response(child.stdout).text();

    await child.exited;

    expect(output).not.toContain('late-secret');
    expect(await Bun.file(secret).text()).toBe('late-secret');
  },
);

test('missing protected paths do not overlay writable parents', async () => {
  const { home, rules } = await setup();
  const execution = { command: 'true', cwd: home, env: {}, inheritEnv: true };

  sandboxExecution(execution, { kind: 'bwrap', binary: '/usr/bin/bwrap' }, rules);

  expect(execution.command).not.toContain(`'--tmpfs' '${home}'`);
  expect(execution.command).not.toContain(`'--bind' '${join(home, 'projects')}'`);
});

test('a protected link to nothing is skipped like a missing path', async () => {
  const { home, rules } = await setup();
  const execution = { command: 'true', cwd: home, env: {}, inheritEnv: true };

  await mkdir(join(home, '.codex'));
  await symlink(join(home, 'nowhere'), join(home, '.codex', 'auth.json'));
  sandboxExecution(execution, { kind: 'bwrap', binary: '/usr/bin/bwrap' }, rules);

  expect(execution.command).not.toContain('auth.json');
});

test.skipIf(sandbox?.kind !== 'bwrap')(
  'writes to HOME persist and existing children can be replaced with missing protected paths',
  async () => {
    const { home, rules } = await setup();

    const execution = {
      command: 'echo persisted > "$HOME/notes.md" && mv "$HOME/projects" "$HOME/renamed"',
      cwd: home,
      env: { HOME: home },
      inheritEnv: true,
    };

    sandboxExecution(execution, sandbox!, rules);

    const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
      cwd: home,
      env: execution.env,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const error = await new Response(child.stderr).text();

    expect([await child.exited, error]).toEqual([0, '']);
    expect(await Bun.file(join(home, 'notes.md')).text()).toBe('persisted\n');
    expect(await Bun.file(join(home, 'renamed/readme.md')).text()).toBe('open project');
    expect(existsSync(join(home, '.codex'))).toBe(false);
  },
);

test('agent writes and edits work on writable files in a non-writable directory', async () => {
  const { home, rules } = await setup();
  const directory = join(home, 'projects');
  const extension = createSandboxedCodingTools({ rules, sandbox: null });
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

  const edit = createSandboxedCodingTools({ rules, sandbox: null }).tools!.find(
    (tool) => tool.name === 'edit',
  )!;

  await edit.execute(
    { path, edits: [{ oldText: 'before', newText: 'after' }] } as never,
    apiIn(home),
    BACKGROUND_CONTEXT,
  );
  expect(await Bun.file(path).text()).toBe(`after\n${padding}`);
});

test.skipIf(sandbox?.kind !== 'seatbelt')(
  'a sandboxed command reaches no blocked port, Keychain tool or shell startup file',
  async () => {
    const { home, rules } = await setup();
    const serve = () => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
    const blocked = serve();
    const own = serve();
    const open = serve();

    const reach = (port: number | undefined) =>
      `(exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null && echo reached-${port} || echo refused-${port}`;

    const execution = {
      command: [
        reach(blocked.port),
        reach(own.port),
        reach(open.port),
        '/usr/bin/security list-keychains >/dev/null 2>&1 && echo keychain-ran || echo keychain-refused',
        `(echo planted >> ${join(home, '.zshrc')}) 2>/dev/null && echo startup-written || echo startup-refused`,
      ].join('; '),
      cwd: home,
      env: {} as Record<string, string>,
      inheritEnv: true,
    };

    sandboxExecution(
      execution,
      withBlocked(sandbox!, [`localhost:${blocked.port}`, `*:${own.port}`]),
      rules,
    );

    try {
      const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
        cwd: home,
        env: { ...process.env, ...execution.env },
        stdout: 'pipe',
        stderr: 'ignore',
      });

      const output = await new Response(child.stdout).text();

      await child.exited;

      expect(output.trim().split('\n')).toEqual([
        `refused-${blocked.port}`,
        `refused-${own.port}`,
        `reached-${open.port}`,
        'keychain-refused',
        'startup-refused',
      ]);
    } finally {
      await Promise.all([blocked.stop(true), own.stop(true), open.stop(true)]);
    }
  },
);

test.skipIf(!sandbox)(
  'a protected file stays protected when a command renames a directory above it or links to it',
  async () => {
    const { home, profile, rules } = await setup();
    const moved = join(home, 'moved');
    const secret = join(home, '.codex', 'auth.json');
    const startup = join(home, '.zshrc');

    await mkdir(join(home, '.codex'));
    await writeFile(secret, 'secret login');
    await writeFile(startup, 'original');

    const execution = {
      command: [
        `mv ${join(home, '.config')} ${moved}`,
        `cat ${join(moved, 'visor', 'state.sqlite')}`,
        `mv ${join(home, '.codex')} ${join(home, 'c')}`,
        `cat ${join(home, 'c', 'auth.json')}`,
        `ln ${secret} ${join(home, 'linked')}`,
        `cat ${join(home, 'linked')}`,
        `ln ${startup} ${join(home, 'z')} && echo changed >> ${join(home, 'z')}`,
        `echo kept > ${join(home, '.config', 'other.txt')} && cat ${join(home, '.config', 'other.txt')}`,
      ].join('; '),
      cwd: home,
      env: {} as Record<string, string>,
      inheritEnv: true,
    };

    sandboxExecution(execution, sandbox!, rules);

    const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
      cwd: home,
      env: { ...process.env, ...execution.env },
      stdout: 'pipe',
      stderr: 'ignore',
    });

    const output = await new Response(child.stdout).text();

    await child.exited;

    expect(output.trim()).toBe('kept');
    expect(existsSync(join(profile, 'state.sqlite'))).toBe(true);
    expect(existsSync(secret)).toBe(true);
    expect(existsSync(moved)).toBe(false);
    expect(await readFile(startup, 'utf8')).toBe('original');
  },
);

const sandboxed = async (
  command: string,
  cwd: string,
  rules: readonly SandboxRule[],
  readOnly: readonly string[] = [],
) => {
  const execution = { command, cwd, env: {} as Record<string, string>, inheritEnv: true };

  sandboxExecution(execution, sandbox!, rules, readOnly);

  const child = Bun.spawn(['/bin/bash', '-c', execution.command], {
    cwd,
    env: { ...process.env, ...execution.env },
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const output = await new Response(child.stdout).text();

  await child.exited;

  return output.trim();
};

test.skipIf(!sandbox)(
  "a memory review's commands read the project they check and change nothing in it",
  async () => {
    const { home: made, rules } = await setup();
    const home = await realpath(made);
    const project = join(home, 'projects');
    const write = `echo changed > ${join(project, 'readme.md')}; touch ${join(project, 'new.md')}`;

    expect(
      await sandboxed(`${write}; cat ${join(project, 'readme.md')}`, home, rules, [project]),
    ).toBe('open project');
    expect(await readFile(join(project, 'readme.md'), 'utf8')).toBe('open project');
    expect(await Bun.file(join(project, 'new.md')).exists()).toBe(false);

    await sandboxed(write, home, rules);
    expect((await readFile(join(project, 'readme.md'), 'utf8')).trim()).toBe('changed');
  },
);

test('a directory a command may only read never opens what the rules hide inside it', async () => {
  const { home, rules } = await setup();
  const execution = { command: 'true', cwd: home, env: {}, inheritEnv: true };

  sandboxExecution(execution, { kind: 'bwrap', binary: '/usr/bin/bwrap' }, rules, [home]);

  const readOnly = execution.command.indexOf(`'--ro-bind' '${home}' '${home}'`);
  const hidden = execution.command.indexOf(`'--tmpfs' '${join(home, '.hermes')}'`);

  expect(readOnly).toBeGreaterThan(-1);
  expect(hidden).toBeGreaterThan(readOnly);
});

test.skipIf(!sandbox)(
  'what a link in the home leads to stays protected after a command moves or rewrites the link',
  async () => {
    // Spelled as the sandbox sees it: a Mac keeps its temporary directories behind /private.
    const { home: made, profile: inside } = await setup();
    const home = await realpath(made);
    const profile = join(home, relative(made, inside));
    const store = join(home, 'dotfiles');
    const login = join(store, 'claude', '.credentials.json');
    const startup = join(store, 'zshrc');

    await mkdir(join(store, 'claude'), { recursive: true });
    await writeFile(login, 'secret login');
    await writeFile(startup, 'original');
    await symlink(join(store, 'claude'), join(home, '.claude'));
    await symlink(startup, join(home, '.zshrc'));

    const rules = compileSandboxRules(sandboxRules({ profile, home, platform: process.platform }));

    await sandboxed(`mv ${join(home, '.claude')} ${join(home, 'x')}`, home, rules);

    const read = await sandboxed(
      [
        `cat ${join(home, 'x', '.credentials.json')}`,
        `cat ${login}`,
        `echo changed >> ${join(home, '.zshrc')}`,
        `echo changed >> ${startup}`,
      ].join('; '),
      home,
      rules,
    );

    expect(read).toBe('');
    expect(await readFile(startup, 'utf8')).toBe('original');

    // A Mac keeps the links themselves in place too, which mounts can't do on Linux.
    if (sandbox?.kind === 'seatbelt') {
      expect((await lstat(join(home, '.claude'))).isSymbolicLink()).toBe(true);
      expect((await lstat(join(home, '.zshrc'))).isSymbolicLink()).toBe(true);
      expect(existsSync(join(home, 'x'))).toBe(false);
    }
  },
);

test.skipIf(!sandbox)(
  'what a link led to stays hidden after the link is made, written through and removed between commands',
  async () => {
    const { home, profile } = await setup();
    const elsewhere = join(home, 'elsewhere');
    const rules = sandboxRules({ profile, home, platform: process.platform });

    await mkdir(elsewhere);
    await sandboxed('true', home, rules);
    await symlink(elsewhere, join(home, '.codex'));
    await writeFile(join(elsewhere, 'auth.json'), 'secret login');
    await sandboxed('true', home, rules);
    await rm(join(home, '.codex'));

    expect(await sandboxed(`cat ${join(elsewhere, 'auth.json')}`, home, rules)).toBe('');
    expect(hiddenBy(rules, await realpath(join(elsewhere, 'auth.json')))).toBe(true);
  },
);

const serving = (path: string, answer: string) =>
  Bun.serve({ unix: path, fetch: () => new Response(answer) });

const curlEach = (paths: string[]) =>
  [
    ...paths.map((path) => `curl --silent --max-time 5 --unix-socket ${path} http://socket/`),
    'echo tried',
  ].join('; ');

test.skipIf(!sandbox)(
  "a sandboxed command can't read the owner's logins, reach the SSH agent or use Git's saved passwords",
  async () => {
    const { home: made, profile: inside } = await setup();
    const home = await realpath(made);
    const profile = join(home, relative(made, inside));
    const agentSocket = join(home, 'agent.sock');
    const token = join(home, '.config', 'gh', 'hosts.yml');
    const key = join(home, '.ssh', 'id_ed25519');

    await mkdir(join(home, '.config', 'gh'), { recursive: true });
    await mkdir(join(home, '.ssh'));
    await writeFile(token, 'oauth_token: secret-token');
    await writeFile(key, 'secret-key');

    const agent = serving(agentSocket, 'agent answered');
    const rules = sandboxRules({ profile, home, platform: process.platform, agentSocket });
    const unguarded = sandboxRules({ profile, home, platform: process.platform });

    try {
      const output = await sandboxed(
        [
          `cat ${token}`,
          `cat ${key}`,
          curlEach([agentSocket, join(home, 'AGENT.SOCK')]),
          // Git's own password helper on a Mac, asked for a host nobody has a password for.
          ...(sandbox?.kind === 'seatbelt'
            ? [
                String.raw`printf "protocol=https\nhost=visor-test.invalid\n\n" | "$(git --exec-path)/git-credential-osxkeychain" get >/dev/null 2>&1; echo "keychain-exit-$?"`,
              ]
            : []),
        ].join('; '),
        home,
        rules,
      );

      expect(output).not.toContain('secret');
      expect(output).toContain('tried');
      expect(output).not.toContain('agent answered');
      expect(await sandboxed(curlEach([agentSocket]), home, unguarded)).toContain('agent answered');

      if (sandbox?.kind === 'seatbelt') expect(output).not.toContain('keychain-exit-0');
    } finally {
      await agent.stop(true);
    }
  },
);

test.skipIf(!sandbox)(
  "a sandboxed command can't reach Rex's control socket, whose panes run unsandboxed",
  async () => {
    const { home: made, profile: inside } = await setup();
    const home = await realpath(made);
    const profile = join(home, relative(made, inside));
    const rexDirectory = join(home, 'rex');
    const rexSocket = join(rexDirectory, 'server.sock');
    const link = join(home, 'rex.sock');

    await mkdir(rexDirectory);

    const rex = serving(rexSocket, 'rex answered');

    await symlink(rexSocket, link);

    const rules = sandboxRules({ profile, home, platform: process.platform, rexDirectory });
    const unguarded = sandboxRules({ profile, home, platform: process.platform });

    try {
      const output = await sandboxed(
        curlEach([rexSocket, link, join(home, 'REX', 'server.sock')]),
        home,
        rules,
      );

      expect(output).toContain('tried');
      expect(output).not.toContain('rex answered');
      expect(await sandboxed(curlEach([rexSocket]), home, unguarded)).toContain('rex answered');
    } finally {
      await rex.stop(true);
    }
  },
);

test.skipIf(!sandbox)(
  'a sandboxed command reaches a socket in its own chat directory',
  async () => {
    const { home: made, profile: inside } = await setup();
    const home = await realpath(made);
    const profile = join(home, relative(made, inside));
    const socket = join(profile, 'chats', 'dev.sock');
    const server = serving(socket, 'chat server answered');
    const rules = sandboxRules({ profile, home, platform: process.platform });

    try {
      expect(await sandboxed(curlEach([socket]), home, rules)).toContain('chat server answered');
    } finally {
      await server.stop(true);
    }
  },
);

test("Bubblewrap hides Rex's directory even before Rex makes it", async () => {
  const { home, profile } = await setup();
  const rexDirectory = join(home, 'run', 'rex');
  const rules = sandboxRules({ profile, home, platform: 'linux', rexDirectory });
  const execution = { command: 'true', cwd: home, env: {}, inheritEnv: true };

  sandboxExecution(execution, { kind: 'bwrap', binary: '/usr/bin/bwrap' }, rules);

  expect(execution.command).toContain(`'--tmpfs' '${rexDirectory}'`);
  expect((await stat(rexDirectory)).mode & 0o777).toBe(0o700);
});

test("a link put in the chats directory's place opens nothing it points at", async () => {
  const { profile, rules } = await setup();
  const chats = join(profile, 'chats');

  await rm(chats, { recursive: true });
  await symlink(profile, chats);

  expect(hiddenBy(rules, join(profile, 'state.sqlite'))).toBe(true);
  expect(hiddenBy(rules, await realpath(join(profile, 'state.sqlite')))).toBe(true);

  const read = createSandboxedCodingTools({ rules, sandbox: null }).tools?.find(
    (item) => item.name === 'read',
  );

  for (const path of [join(profile, 'state.sqlite'), join(chats, 'state.sqlite')]) {
    await expect(
      read!.execute({ path } as never, apiIn(profile), BACKGROUND_CONTEXT),
    ).rejects.toThrow('private to the app');
  }
});

test.skipIf(!sandbox)(
  "a sandboxed command can't swap the chats directory for a link to read the profile around it",
  async () => {
    const { home, profile, rules } = await setup();
    const chats = join(profile, 'chats');
    const database = join(profile, 'state.sqlite');
    const run = (command: string) => sandboxed(command, home, rules);

    await run(`rm -rf ${chats}; ln -s ${profile} ${chats}`);

    expect(
      await run(
        [database, join(chats, 'state.sqlite'), join(chats, 'visor', 'state.sqlite')]
          .map((path) => `cat ${path}`)
          .join('; '),
      ),
    ).toBe('');
    expect(hiddenBy(rules, database)).toBe(true);
    expect(await run(`echo kept > ${join(chats, 'n.md')} && cat ${join(chats, 'n.md')}`)).toBe(
      'kept',
    );
  },
);
