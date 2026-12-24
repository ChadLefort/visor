import {
  appendFile,
  chmod,
  copyFile,
  mkdir,
  readFile,
  rmdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { delimiter, isAbsolute, join, normalize } from 'node:path';

import { BUNDLE_ID, NATIVE_BUNDLE_ID } from '@visor/shared/build/desktop-runtime';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { contains } from '@visor/shared/profile/paths.node';
import {
  currentStash,
  freshDirectory,
  keptTrials,
  stashDirectory,
  trialDirectory,
} from '@visor/shared/profile/profile-directories.node';
import { exists } from '@visor/shared/profile/profile-files.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';
import { PI_AGENT, PI_DIRECTORY, VISOR_PROFILE } from '@visor/shared/profile/profile-layout';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { makePrivate, move } from './files';
import type { Profile } from './files';

export type Scenario = 'no-pi' | 'with-pi';

const MAC_APP_DIRECTORIES = ['Application Support', 'WebKit', 'Caches'].flatMap((directory) =>
  [BUNDLE_ID, NATIVE_BUNDLE_ID].map((id) => `Library/${directory}/${id}`),
);

const statePaths = (home: string, platform: Platform) =>
  [
    VISOR_PROFILE,
    '.cache/visor',
    PI_DIRECTORY,
    '.agents',
    ...(platform === 'darwin' ? MAC_APP_DIRECTORIES : []),
  ].map((path) => join(home, path));

const ownedDirectory = async (directory: string) =>
  (await stat(directory).catch(() => undefined))?.uid === process.getuid?.();

const isCommand = async (file: string) => {
  const info = await stat(file).catch(() => undefined);

  return Boolean(info && !info.isDirectory() && info.mode & 0o111);
};

const piCommands = async (profile: Profile) => {
  const directories = [
    ...new Set(profile.path.split(delimiter).filter((directory) => isAbsolute(directory))),
  ];

  const found: string[] = [];

  for (const directory of directories.map((directory) => normalize(directory).replace(/\/$/, ''))) {
    const file = join(directory, 'pi');

    if (profile.practice && !contains(profile.home, file)) continue;

    if ((await ownedDirectory(directory)) && (await isCommand(file)) && !found.includes(file)) {
      found.push(file);
    }
  }

  return found;
};

type Entry = { original: string; name: string };

const ITEM = /^item-\d+$/;

const readManifest = async (directory: string): Promise<Entry[]> =>
  (await readFile(join(directory, 'manifest.tsv'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line, index) => {
      const [original = '', name = '', ...rest] = line.split('\t');

      if (
        rest.length ||
        !isAbsolute(original) ||
        normalize(original) !== original ||
        !ITEM.test(name)
      ) {
        throw new Error(
          `Line ${index + 1} of ${directory}/manifest.tsv isn't one this tool wrote; nothing was changed.`,
        );
      }

      return { original, name };
    });

const readScenario = async (directory: string) =>
  (await readFile(join(directory, 'scenario'), 'utf8').catch(() => 'unknown')).trim();

export const status = async (profile: Profile) => {
  const stash = await currentStash(profile.home);

  if (stash) {
    profile.say(`== stashed in ${stash} (${await readScenario(stash)})`);

    for (const { original, name } of await readManifest(stash)) {
      profile.say(
        `   ${(await exists(join(stash, name))) ? 'set aside' : 'already back'}: ${original}`,
      );
    }

    profile.say('   run: bun run profile fresh restore');
  } else {
    profile.say('== nothing is stashed; this is your own setup.');
  }

  for (const name of await keptTrials(profile.home)) {
    profile.say(`   kept trial: ${join(freshDirectory(profile.home), name)}`);
  }
};

const PI_FILES = ['auth.json', 'models.json'];

const leavePlainPi = async (profile: Profile, setAside: string | undefined) => {
  if (!setAside) {
    profile.say('   there was no ~/.pi to take sign-ins from.');

    return;
  }

  const agent = join(profile.home, PI_AGENT);

  await mkdir(agent, { recursive: true, mode: 0o700 });

  for (const file of PI_FILES) {
    if (!(await exists(join(setAside, 'agent', file)))) continue;

    await copyFile(join(setAside, 'agent', file), join(agent, file));
    await chmod(join(agent, file), 0o600);
    profile.say(`   left for Pi: ~/${PI_AGENT}/${file}`);
  }
};

const itemFor = (entries: Entry[], original: string) =>
  entries.find((entry) => entry.original === original)?.name;

export const stash = async (profile: Profile, scenario: Scenario) => {
  if (await currentStash(profile.home)) {
    throw new Error('Something is already stashed. Run: bun run profile fresh restore');
  }

  await profile.visor.stop();

  const directory = stashDirectory(profile.home, profile.now());

  await makePrivate(profile, directory);
  await writeFile(join(directory, 'scenario'), `${scenario}\n`);
  await writeFile(join(directory, 'manifest.tsv'), '');

  const paths = [
    ...statePaths(profile.home, profile.platform),
    ...(scenario === 'no-pi' ? await piCommands(profile) : []),
  ];

  const entries: Entry[] = [];

  for (const original of paths) {
    if (!(await exists(original))) continue;

    const name = `item-${String(entries.length + 1).padStart(2, '0')}`;

    // Written before the move, so a stash that stops here is still undone by restore.
    await appendFile(join(directory, 'manifest.tsv'), `${original}\t${name}\n`);
    entries.push({ original, name });
    await move(profile, original, join(directory, name));
    profile.say(`   set aside: ${original}`);
  }

  if (scenario === 'with-pi') {
    const pi = itemFor(entries, join(profile.home, PI_DIRECTORY));

    await leavePlainPi(profile, pi && join(directory, pi));
  }

  profile.say(`== ready: this machine now looks like one that has never run Visor (${scenario}).`);
  profile.say(
    profile.platform === 'darwin'
      ? '   Open Visor and go through first launch.'
      : '   Start Visor (systemctl --user start visor, or the app) and go through first launch.',
  );
  profile.say(
    '   Not reset: your gh, jira, Claude Code and Codex logins, your shell profile and your Keychain.',
  );
  profile.say('   When you are done: bun run profile fresh restore');
};

const readJsonObject = async (file: string) =>
  z.safeParse(JsonObjectSchema, JSON.parse(await readFile(file, 'utf8'))).data;

/**
 * A sign-in can renew its tokens during the trial, which leaves the copy set aside out of date.
 * Providers in both files take the trial's entry, so nothing asks you to sign in again.
 */
const carrySignIns = async (profile: Profile, yours: string, trial: string) => {
  if (!(await exists(yours)) || !(await exists(trial))) return;

  const [mine, theirs] = await Promise.all([readJsonObject(yours), readJsonObject(trial)]).catch(
    () => [],
  );

  if (!mine || !theirs) {
    profile.say(
      "   renewed sign-ins couldn't be carried back; a provider may ask you to sign in again.",
    );

    return;
  }

  const renewed = Object.keys(mine).filter(
    (name) => Object.hasOwn(theirs, name) && !Bun.deepEquals(theirs[name], mine[name]),
  );

  if (!renewed.length) return;

  for (const name of renewed) mine[name] = theirs[name];

  await writeFileAtomic(yours, JSON.stringify(mine, null, 2));
  profile.say(`   carried renewed sign-ins back for: ${renewed.sort().join(', ')}`);
};

const putBack = async (profile: Profile, stashed: string, trial: string, entries: Entry[]) => {
  for (const { original, name } of entries) {
    if (!(await exists(join(stashed, name)))) continue;

    if (await exists(original)) {
      await move(profile, original, join(trial, name));
      profile.say(`   kept the trial's: ${original}`);
    }

    await move(profile, join(stashed, name), original);
    profile.say(`   put back: ${original}`);
  }
};

export const restore = async (profile: Profile) => {
  const stashed = await currentStash(profile.home);

  if (!stashed) throw new Error('Nothing is stashed.');

  const entries = await readManifest(stashed);

  const stopped = await profile.visor.stop();

  const trial = trialDirectory(profile.home, profile.now());

  try {
    await makePrivate(profile, trial);
    await putBack(profile, stashed, trial, entries);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Visor was left stopped. Nothing was deleted: what isn't back yet is still in ${stashed}, and what the trial made is in ${trial}.`,
      { cause: error },
    );
  }

  const pi = itemFor(entries, join(profile.home, PI_DIRECTORY));

  if ((await readScenario(stashed)) === 'with-pi' && pi) {
    await carrySignIns(
      profile,
      join(profile.home, PI_AGENT, 'auth.json'),
      join(trial, pi, 'agent/auth.json'),
    );
  }

  await move(profile, join(stashed, 'manifest.tsv'), join(trial, 'manifest.tsv'));

  if (await exists(join(stashed, 'scenario'))) {
    await move(profile, join(stashed, 'scenario'), join(trial, 'scenario'));
  }

  await rmdir(stashed).catch(() =>
    profile.say(`   ${stashed} still has files in it; look before removing it.`),
  );

  await profile.visor.start(stopped);
  profile.say('== your own setup is back.');
  profile.say(`   What the trial created is in ${trial}`);
  profile.say('   Delete it yourself when you no longer want it.');
};
