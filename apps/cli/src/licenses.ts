import { exitWith } from '@visor/cli-shared/cli/program';
import { defineCommand } from 'citty';

// `bun run notices` writes it; the build compiles it into the binary.
import notices from './THIRD-PARTY-NOTICES.md' with { type: 'text' };

/** `visor licenses`: the licences of the third-party code compiled into this visor. */
export const licensesCommand = defineCommand({
  meta: { description: 'Print the licences of the third-party code visor carries' },
  run() {
    process.stdout.write(notices);

    return exitWith(0);
  },
});
