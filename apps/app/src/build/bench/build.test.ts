import { expect, it } from 'bun:test';

import { cliBuildEnvironment, pageBytes } from './build';

const manifest = {
  'src/client.tsx': { file: 'assets/entry.js', isEntry: true, imports: ['_shared.js'] },
  '_shared.js': { file: 'assets/shared.js', css: ['assets/shared.css'] },
  'src/routes/settings.tsx': {
    file: 'assets/settings.js',
    src: 'src/routes/settings.tsx',
    imports: ['_shared.js'],
    css: ['assets/settings.css', 'assets/shared.css'],
  },
  'src/routes/_workspace.code.tsx': {
    file: 'assets/code.js',
    src: 'src/routes/_workspace.code.tsx',
  },
};

const sizes = new Map([
  ['assets/entry.js', 100],
  ['assets/shared.js', 20],
  ['assets/shared.css', 2],
  ['assets/settings.js', 10],
  ['assets/settings.css', 3],
  ['assets/code.js', 1000],
]);

it('counts entry and route static imports once without unrelated routes', () => {
  const metrics = pageBytes(manifest, sizes);

  expect(metrics.find(({ name }) => name === 'bundle: /settings js')).toMatchObject({ value: 130 });
  expect(metrics.find(({ name }) => name === 'bundle: /settings css')).toMatchObject({ value: 5 });
});

for (const suffix of ['', '?tsr-split=component']) {
  it(`includes the settings index and redirected section with static dependencies (${suffix || 'unsplit'})`, () => {
    const metrics = pageBytes(
      {
        ...manifest,
        [`src/routes/settings.index.tsx${suffix}`]: {
          file: 'assets/settings-index.js',
          src: `src/routes/settings.index.tsx${suffix}`,
          imports: ['_shared.js', '_index-dependency.js'],
        },
        '_index-dependency.js': { file: 'assets/index-dependency.js' },
        [`src/routes/settings.$section.tsx${suffix}`]: {
          file: 'assets/settings-section.js',
          src: `src/routes/settings.$section.tsx${suffix}`,
          imports: ['_shared.js', '_section-dependency.js'],
          css: ['assets/section.css', 'assets/shared.css'],
        },
        '_section-dependency.js': {
          file: 'assets/section-dependency.js',
          imports: ['_shared.js'],
          css: ['assets/section-dependency.css'],
        },
      },
      new Map([
        ...sizes,
        ['assets/settings-index.js', 30],
        ['assets/index-dependency.js', 40],
        ['assets/settings-section.js', 50],
        ['assets/section-dependency.js', 60],
        ['assets/section.css', 7],
        ['assets/section-dependency.css', 11],
      ]),
    );

    expect(metrics.find(({ name }) => name === 'bundle: /settings js')).toMatchObject({
      value: 310,
    });
    expect(metrics.find(({ name }) => name === 'bundle: /settings css')).toMatchObject({
      value: 23,
    });
  });
}

it("builds visor without the owner's own visor", () => {
  expect(
    cliBuildEnvironment({
      PATH: '/usr/bin',
      VISOR_CLI_PATH: '/owner/bin/visor',
      VISOR_CLI_ENTRY: '/owner/src/index.ts',
      VISOR_CLI_OUT: '/owner/bin/visor',
    }),
  ).toEqual({ PATH: '/usr/bin' });
});
