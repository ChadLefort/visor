// Writes what the Apple apps carry from the shared packages (`bun run ios:contract`).
import { join } from 'node:path';

import { ROOT } from '../repo';
import {
  GLYPH_FONT,
  GLYPH_LICENSE,
  IOS_CONTRACT,
  IOS_GLYPH_FONT,
  IOS_GLYPH_LICENSE,
  IOS_MONO_FONT,
  iosContract,
  MONO_FONT,
} from './ios-contract';

await Bun.write(join(ROOT, IOS_CONTRACT), iosContract());
await Bun.write(join(ROOT, IOS_MONO_FONT), Bun.file(join(ROOT, MONO_FONT)));
await Bun.write(join(ROOT, IOS_GLYPH_FONT), Bun.file(join(ROOT, GLYPH_FONT)));
await Bun.write(join(ROOT, IOS_GLYPH_LICENSE), Bun.file(join(ROOT, GLYPH_LICENSE)));
