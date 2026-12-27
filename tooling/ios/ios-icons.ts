import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  colorSets,
  drawnSets,
  FILE_ICONS,
  fileIconsJson,
  INFO,
  WIDGET_ASSETS,
} from './ios-icon-sets';

const writeSet = async (
  directory: string,
  contents: unknown,
  files: Record<string, Uint8Array> = {},
) => {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'Contents.json'), `${JSON.stringify(contents, null, 2)}\n`);

  for (const [name, data] of Object.entries(files)) await writeFile(join(directory, name), data);
};

await writeSet(WIDGET_ASSETS, { info: INFO });

for (const [catalog, sets] of Object.entries(drawnSets())) {
  await writeSet(catalog, { info: INFO });

  for (const { name, draw } of sets) {
    const { contents, files } = await draw();

    await writeSet(join(catalog, name), contents, files);
  }
}

for (const [directory, contents] of Object.entries(colorSets())) {
  await writeSet(directory, contents);
}

await writeFile(FILE_ICONS, await fileIconsJson());
