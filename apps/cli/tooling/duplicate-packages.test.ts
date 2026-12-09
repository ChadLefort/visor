import { expect, it } from 'bun:test';

import { bundledInputs, duplicatePackages } from './duplicate-packages';

it('finds a shared package the bundle carries from two directories', () => {
  expect(
    duplicatePackages([
      'node_modules/react/index.js',
      'node_modules/react/cjs/react.production.js',
      '../my-visor/node_modules/react/index.js',
      'node_modules/@opentui/react/index.js',
      '../my-visor/node_modules/@opentui/react/index.js',
      'node_modules/citty/dist/index.mjs',
      '../my-visor/node_modules/citty/dist/index.mjs',
      'node_modules/@opentui/react/node_modules/react-reconciler/index.js',
      'packages/cli-shared/src/cli/visor.ts',
    ]),
  ).toEqual([
    { name: 'react', folders: ['../my-visor/node_modules/react', 'node_modules/react'] },
    {
      name: '@opentui/react',
      folders: ['../my-visor/node_modules/@opentui/react', 'node_modules/@opentui/react'],
    },
  ]);
  expect(duplicatePackages(['node_modules/react/index.js', 'src/index.ts'])).toEqual([]);
});

it('fails a build Bun returned no metafile for', () => {
  expect(() => bundledInputs({ metafile: undefined })).toThrow('no metafile');
  expect(
    bundledInputs({
      metafile: { inputs: { 'src/index.ts': { bytes: 1, imports: [] } }, outputs: {} },
    }),
  ).toEqual(['src/index.ts']);
});
