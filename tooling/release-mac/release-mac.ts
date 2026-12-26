// oxlint-disable-next-line visor/comments -- how to run it on release day
// Finishes a release on the owner's Mac: builds, signs, notarizes and checks the two Mac files from
// the tag, waits for GitHub's draft, adds them to it and publishes it. Push the tag first. After a
// failure, run it again: it keeps what's finished.
//
//   bun run release:mac [--draft]
//
// --draft stops before publishing.
import { parseArgs } from 'node:util';

import { xcodeEnv } from '../ios/xcode';
import { createGithub } from './github-release';
import { releaseFromMac } from './release-steps';
import { developerIdSigning } from './requirements';

const { values } = parseArgs({ options: { draft: { type: 'boolean', default: false } } });

Object.assign(process.env, xcodeEnv());

// oxlint-disable-next-line visor/comments -- macOS locks the keychain when the Mac sleeps
Bun.spawn(['/usr/bin/caffeinate', '-di', '-w', String(process.pid)]).unref();

try {
  const { published, url } = await releaseFromMac({
    github: createGithub(),
    sign: developerIdSigning,
    notarized: true,
    draftOnly: values.draft,
  });

  console.log(
    published
      ? `Published ${url}. Next: bun run release:cask.`
      : `The draft is complete: ${url}. Run this again without --draft to publish it.`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
