import { join } from 'node:path';

import { frameIconFiles } from './frame-icons/frame-icon-files';
import { ROOT } from './repo';

for (const [path, text] of Object.entries(await frameIconFiles())) {
  await Bun.write(join(ROOT, path), text);
  console.log(`Wrote ${path}`);
}
