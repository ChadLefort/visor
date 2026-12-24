import { expect, it } from 'bun:test';

import { shellChunkGroup } from './shell-chunks';

const SOURCE = '/visor/apps/app/src';
const UI = '/visor/packages/ui/src';

const route = (name: string) => `${SOURCE}/routes/${name}.tsx`;
const component = (name: string) => `${route(name)}?tsr-split=component`;
const web = (name: string) => `${SOURCE}/web/${name}`;

const imports: Record<string, { now?: string[]; later?: string[] }> = {
  [`${SOURCE}/routeTree.gen.ts`]: {
    now: ['_workspace', '_workspace.code', 'settings', 'git'].map(route),
  },
  [route('_workspace')]: { now: [web('entry.ts')], later: [component('_workspace')] },
  [component('_workspace')]: {
    now: [
      web('Sidebar.tsx'),
      web('entry.ts'),
      web('Rail.tsx'),
      web('Heading.tsx'),
      `${UI}/toast.ts`,
    ],
  },
  [route('_workspace.code')]: { later: [component('_workspace.code')] },
  [component('_workspace.code')]: { now: [web('CodePage.tsx'), web('Sidebar.tsx')] },
  [route('settings')]: { later: [component('settings')] },
  [component('settings')]: {
    now: [web('Rail.tsx')],
    later: [web('settings/SettingsSections.tsx'), route('_workspace')],
  },
  [web('settings/SettingsSections.tsx')]: { now: [web('Heading.tsx')] },
  [route('git')]: { later: [component('git')] },
  [component('git')]: { later: [web('GitDialog.tsx')] },
  [web('GitDialog.tsx')]: { now: [`${UI}/toast.ts`] },
  [web('Sidebar.tsx')]: { now: [web('sidebar.css'), '/visor/node_modules/zustand/index.js'] },
};

const graph = {
  getModuleInfo: (id: string) => ({
    importedIds: imports[id]?.now ?? [],
    dynamicallyImportedIds: imports[id]?.later ?? [],
  }),
};

const chunkOf = (id: string) => shellChunkGroup(SOURCE).name(id, graph);

it("joins the workspace shell's own modules and stylesheets", () => {
  expect(chunkOf(web('Sidebar.tsx'))).toBe('workspace-shell');
  expect(chunkOf(web('sidebar.css'))).toBe('workspace-shell');
});

it('keeps what other pages load out of it, so none of them loads the shell', () => {
  expect(chunkOf(web('Rail.tsx'))).toBe('shell-and-settings');
  expect(chunkOf(web('Heading.tsx'))).toBe('shell-and-settings-sections');
  expect(chunkOf(`${UI}/toast.ts`)).toBe('shell-and-others');
});

it("leaves the entry's modules, routes, packages and one page's own code where they were", () => {
  expect(chunkOf(component('_workspace'))).toBeUndefined();
  expect(chunkOf(web('entry.ts'))).toBeUndefined();
  expect(chunkOf('/visor/node_modules/zustand/index.js')).toBeUndefined();
  expect(chunkOf(web('CodePage.tsx'))).toBeUndefined();
});

it('stops the build when a page it names has moved', () => {
  expect(() =>
    shellChunkGroup(SOURCE).name(web('Sidebar.tsx'), { getModuleInfo: () => null }),
  ).toThrow('review shell-chunks.ts');
});
