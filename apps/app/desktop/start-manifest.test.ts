import { expect, test } from 'bun:test';

import { stripRouteSourcePaths } from './start-manifest';

test('the runtime route manifest keeps assets and no build machine locations across JavaScript spellings', async () => {
  for (const field of [
    'filePath: "/fixture/project/src/root.tsx"',
    "'filePath': '/fixture/project/src/root.tsx'",
  ]) {
    const code = `export const manifest = { routes: { root: { ${field}, css: ["/assets/a.css"], scripts: [{ attrs: { src: "/assets/a.js", type: "module" } }] } } };`;

    const module = await import(
      `data:text/javascript,${encodeURIComponent(await stripRouteSourcePaths(code))}`
    );

    expect(module.manifest).toEqual({
      routes: {
        root: {
          css: ['/assets/a.css'],
          scripts: [{ attrs: { src: '/assets/a.js', type: 'module' } }],
        },
      },
    });
  }
});
