// Writes what the Apple apps carry from the shared packages (`bun run ios:contract`).
import { join } from 'node:path';

import { ROOT } from '../repo';
import { FONT_FILES, FONTS, IOS_CONTRACT, IOS_FONTS, iosContract } from './ios-contract';

await Bun.write(join(ROOT, IOS_CONTRACT), iosContract());

for (const file of FONT_FILES) {
  await Bun.write(join(ROOT, IOS_FONTS, file), Bun.file(join(ROOT, FONTS, file)));
}
