// oxlint-disable-next-line visor/comments -- how to run it, and what Android asks for
// Sets the Release workflow's secrets on GitHub, from the frame's keystore. They go into the
// repository's `release` environment, which must exist. Running it again replaces what it sets:
//
//   bun run release:secrets
//
// The keystore must be the one the installed frame app is signed with: Android refuses an update
// signed with another key.
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { passwordPrompt } from '@visor/app/src/server/auth/passwords/password-prompt';

import { REPOSITORY } from './repository';
import { REQUIRED_SECRETS } from './required-secrets';

const IN_RELEASE = ['--repo', REPOSITORY, '--env', 'release'];

// A failure names only the command, never its arguments, which hold secrets.
const run = (command: string[], input?: string) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, {
    stdin: input === undefined ? 'ignore' : Buffer.from(input),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (exitCode !== 0) {
    throw new Error(`${command.slice(0, 2).join(' ')} failed: ${stderr.toString().trim()}`);
  }

  return stdout.toString();
};

const ask = async (label: string) => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });

  try {
    return (await terminal.question(label)).trim();
  } finally {
    terminal.close();
  }
};

const askFile = async (label: string) => {
  const path = await ask(label);

  if (!path) return undefined;

  const file = resolve(path.replace(/^~(?=$|\/)/, homedir()));

  if (!(await Bun.file(file).exists())) throw new Error(`No file at ${file}.`);

  return file;
};

const base64 = async (file: string) =>
  Buffer.from(await Bun.file(file).arrayBuffer()).toString('base64');

const setSecret = (name: string, value: string) => {
  run(['gh', 'secret', 'set', name, ...IN_RELEASE], value);
  console.log(`Set ${name}.`);
};

const setFrameKeystore = async () => {
  const keystore = await askFile("The frame's keystore (Enter to skip): ");

  if (!keystore) return;

  const password = await passwordPrompt("The keystore's password: ");
  const alias = await ask("The key's alias (Enter for frame): ");
  const keyPassword = await passwordPrompt("The key's password (Enter for the keystore's): ");

  setSecret('VISOR_FRAME_KEYSTORE_BASE64', await base64(keystore));
  setSecret('VISOR_FRAME_KEYSTORE_PASS', password);

  if (alias) setSecret('VISOR_FRAME_KEY_ALIAS', alias);

  if (keyPassword) setSecret('VISOR_FRAME_KEY_PASS', keyPassword);
};

console.log(`Release secrets for ${REPOSITORY}.`);
await setFrameKeystore();

const set = new Set(
  run(['gh', 'secret', 'list', ...IN_RELEASE])
    .split('\n')
    .map((line) => line.split('\t')[0]),
);

const missing = REQUIRED_SECRETS.filter((name) => !set.has(name));

console.log(
  missing.length === 0
    ? 'Every secret a release needs is set.'
    : `A release still needs: ${missing.join(', ')}.`,
);
