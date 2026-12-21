import { resolve } from 'node:path';

import { uploadDsyms } from './ios-dsyms-upload';

const args = process.argv.slice(2);
const directory = args.find((argument) => argument !== '--mac');

if (!directory) {
  console.log(
    "Usage: bun run ios:dsyms <the archive's dSYMs directory, or the build products> [--mac]",
  );
} else {
  await uploadDsyms(resolve(directory), args.includes('--mac') ? 'visor-mac' : 'visor-ios');
}
