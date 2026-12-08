import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const fakeSentryCli = async (directory: string, signedIn: boolean, failing = 'none') => {
  const log = join(directory, 'calls.log');
  const script = join(directory, 'sentry');

  await writeFile(
    script,
    `#!/bin/sh
echo "$SENTRY_ORG/$SENTRY_PROJECT $*" >> '${log}'
[ "$1 $2" = "auth status" ] && exit ${signedIn ? 0 : 1}
[ "$1 $2" = "${failing}" ] && { echo "server said no" >&2; exit 1; }
exit 0
`,
  );
  await chmod(script, 0o755);

  return {
    env: { PATH: directory },
    calls: async () =>
      (
        await Bun.file(log)
          .text()
          .catch(() => '')
      )
        .trim()
        .split('\n')
        .filter(Boolean),
  };
};
