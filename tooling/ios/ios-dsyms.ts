import { resolve } from 'node:path';

import { uploadDsyms } from './ios-dsyms-upload';

const directory = process.argv[2];

if (!directory) {
  console.log("Usage: bun run ios:dsyms <the archive's dSYMs directory, or the build products>");
} else await uploadDsyms(resolve(directory));
