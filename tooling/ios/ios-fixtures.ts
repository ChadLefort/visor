import { join } from 'node:path';

import { captured, CAPTURES, FIXTURES } from './ios-fixture-captures';

// oxlint-disable-next-line visor/comments -- fixtures regenerate from a live demo
// `bun run ios:fixtures http://127.0.0.1:<port>` rewrites the fixtures from a demo started with `--port 0`.
const origin = process.argv[2];

if (!origin) {
  throw new Error('Usage: bun tooling/ios/ios-fixtures.ts <origin of a running dev:demo>');
}

for (const [name, capture] of Object.entries(CAPTURES)) {
  if (!capture.path) continue;

  await Bun.write(
    join(FIXTURES, name),
    `${JSON.stringify(await captured(origin, capture), null, 2)}\n`,
  );
}
