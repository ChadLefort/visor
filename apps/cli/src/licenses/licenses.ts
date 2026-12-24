import { exitWith } from '@visor/cli-shared/cli/program';
import { defineCommand } from 'citty';

// `bun run notices` writes it; the build compiles it into the binary.
import notices from './THIRD-PARTY-NOTICES.md' with { type: 'text' };

export const licensesCommand = defineCommand({
  meta: { description: 'Print the licences of the third-party code visor carries' },
  async run() {
    await new Promise((written) => {
      process.stdout.write(notices, written);
    });

    return exitWith(0);
  },
});
