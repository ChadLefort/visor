import { afterEach, expect, it } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { removeOwnEntry } from './own-config';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const ENDPOINT = 'http://127.0.0.1:3000/api/mcp';

const start = async (existing?: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-antigravity-config-'));

  directories.push(directory);

  const configFile = join(directory, '.gemini/config/mcp_config.json');

  if (existing !== undefined) {
    await mkdir(dirname(configFile), { recursive: true });
    await writeFile(configFile, existing);
  }

  return { folder: directory, configFile, config: () => readFile(configFile, 'utf8') };
};

const WITH_VISOR = `{
    // my servers
    "mcpServers": {
        "docs":   { "serverUrl": "https://docs.example/mcp" },
        "visor": { "serverUrl": "${ENDPOINT}" }
    },
    "theme": "dark"
}
`;

it('takes out the entry with no credential that Visor once wrote, and nothing else', async () => {
  const { configFile, config } = await start(WITH_VISOR);

  await removeOwnEntry(configFile, ENDPOINT);

  const text = await config();

  expect(text).not.toContain('visor');
  expect(text).toContain('// my servers');
  expect(text).toContain('"docs":   { "serverUrl": "https://docs.example/mcp" }');
  expect(text).toContain('"theme": "dark"');
});

it("leaves an entry the owner pointed somewhere else, and a file it can't read as JSON", async () => {
  const elsewhere = WITH_VISOR.replace(ENDPOINT, 'http://127.0.0.1:4000/api/mcp');
  const other = await start(elsewhere);

  await removeOwnEntry(other.configFile, ENDPOINT);

  expect(await other.config()).toBe(elsewhere);

  const broken = await start('{ "mcpServers": ');

  await removeOwnEntry(broken.configFile, ENDPOINT);

  expect(await broken.config()).toBe('{ "mcpServers": ');
});

it('makes no file where there was none, and writes through a link to the real one', async () => {
  const none = await start();

  await removeOwnEntry(none.configFile, ENDPOINT);

  expect(await Bun.file(none.configFile).exists()).toBe(false);

  const { folder: directory, configFile, config } = await start();
  const real = join(directory, 'dotfiles/mcp_config.json');

  await mkdir(dirname(real), { recursive: true });
  await mkdir(dirname(configFile), { recursive: true });
  await writeFile(real, WITH_VISOR);
  await symlink(real, configFile);

  await removeOwnEntry(configFile, ENDPOINT);

  expect((await lstat(configFile)).isSymbolicLink()).toBe(true);
  expect(await config()).not.toContain('visor');
});
