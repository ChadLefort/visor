import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createAntigravityTools } from './tools-link';

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const start = async (existing?: string, endpoint = 'http://127.0.0.1:3000/api/mcp') => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-antigravity-config-'));

  folders.push(folder);

  const configFile = join(folder, '.gemini/config/mcp_config.json');

  if (existing !== undefined) {
    await mkdir(dirname(configFile), { recursive: true });
    await writeFile(configFile, existing);
  }

  let signedIn = true;
  let at = endpoint;

  const link = createAntigravityTools({
    configFile,
    endpoint: () => at,
    signedIn: async () => signedIn,
  });

  return {
    link,
    config: () => readFile(configFile, 'utf8'),
    moveTo: (next: string) => {
      at = next;
    },
    signOut: () => {
      signedIn = false;
    },
  };
};

const OTHERS = `{
    // my servers
    "mcpServers": {
        "docs":   { "serverUrl": "https://docs.example/mcp" }
    },
    "theme": "dark"
}
`;

it('adds one visor entry and leaves the rest of the file as it was', async () => {
  const { link, config } = await start(OTHERS);

  await link.sync();

  const text = await config();

  expect(text).toContain('// my servers');
  expect(text).toContain('"docs":   { "serverUrl": "https://docs.example/mcp" }');
  expect(text).toContain('"theme": "dark"');
  expect(text).toContain('"serverUrl": "http://127.0.0.1:3000/api/mcp"');
  expect(await link.status()).toEqual({ added: true });
});

it('creates the config when there is none, changes nothing on a repeat, and follows a new endpoint', async () => {
  const { link, config, moveTo } = await start();

  await link.sync();

  const first = await config();

  await link.sync();

  expect(await config()).toBe(first);

  moveTo('http://127.0.0.1:4000/api/mcp');
  await link.sync();

  expect(await config()).toContain('http://127.0.0.1:4000/api/mcp');
  expect(await config()).not.toContain('3000');
});

it("takes out only Visor's entry", async () => {
  const { link, config } = await start(OTHERS);

  await link.sync();
  await link.remove();

  const text = await config();

  expect(text).toContain('"docs":   { "serverUrl": "https://docs.example/mcp" }');
  expect(text).not.toContain('"visor"');
  expect(await link.status()).toEqual({ added: false });
});

it('writes nothing while signed out', async () => {
  const { link, config, signOut } = await start(OTHERS);

  signOut();
  await link.sync();

  expect(await config()).toBe(OTHERS);
});

it("says why when the config can't be written, and leaves a file that isn't JSON alone", async () => {
  const broken = '{ "mcpServers": ';
  const { link, config } = await start(broken);

  await link.sync();

  expect(await config()).toBe(broken);
  expect((await link.status()).failure).toContain("isn't valid JSON");
});
