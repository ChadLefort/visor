// oxlint-disable-next-line visor/comments -- how to run it on release day
// Finishes a release on the owner's Mac: builds, signs, notarizes and checks the two Mac files from
// the tag, puts them in a draft with the files for the other systems and publishes it. Push the tag
// first. After a failure, run it again: it keeps what's finished.
//
//   bun run release:mac [--built <folder>] [--draft]
//
// --built takes the files for the other systems from a folder and makes the draft itself. Without
// it, they come from the draft of GitHub's Release run, which it waits for. --draft stops before
// publishing.
import { parseArgs } from 'node:util';

import { xcodeEnv } from '../ios/xcode';
import { releaseFromMac } from './release-steps';

const { values } = parseArgs({
  options: { built: { type: 'string' }, draft: { type: 'boolean', default: false } },
});

Object.assign(process.env, xcodeEnv());

// oxlint-disable-next-line visor/comments -- macOS locks the keychain when the Mac sleeps
Bun.spawn(['/usr/bin/caffeinate', '-di', '-w', String(process.pid)]).unref();

try {
  const { published, url } = await releaseFromMac({ built: values.built, draftOnly: values.draft });

  console.log(
    published
      ? `Published ${url}. Next: bun run release:cask.`
      : `The draft is complete: ${url}. Run this again without --draft to publish it.`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
