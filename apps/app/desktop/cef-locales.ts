import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

// oxlint-disable-next-line visor/comments
// Chromium falls back to en-US, its own language, when it has no strings for the user's, so only
// English ships. The gendered directories hold the forms it picks when macOS sets a term of address.
const ENGLISH = /^en(?:_(?:FEMININE|MASCULINE|NEUTER))?\.lproj$/;

export const keepEnglishLocales = async (framework: string) => {
  const resources = join(framework, 'Resources');
  const locales = (await readdir(resources)).filter((name) => name.endsWith('.lproj'));

  if (!locales.includes('en.lproj')) {
    throw new Error('The Chromium framework has no English strings.');
  }

  await Promise.all(
    locales
      .filter((name) => !ENGLISH.test(name))
      .map((name) => rm(join(resources, name), { recursive: true })),
  );
};

export const keepEnglishPaks = async (locales: string) => {
  const paks = await readdir(locales);

  if (!paks.includes('en-US.pak')) throw new Error("CEF's locales have no US English.");

  await Promise.all(
    paks.filter((name) => name !== 'en-US.pak').map((name) => rm(join(locales, name))),
  );
};
