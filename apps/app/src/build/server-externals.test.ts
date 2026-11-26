import { expect, it } from 'bun:test';

import { externalizeServerPackages, RESOURCE_PACKAGES } from './server-externals';

it('externalizes server resource packages and their subpath imports without matching prefixes', () => {
  const plugin = externalizeServerPackages(RESOURCE_PACKAGES);
  const resolveId = typeof plugin.resolveId === 'function' ? plugin.resolveId : undefined;
  const resolve = (id: string) => resolveId?.call({} as never, id, undefined, {} as never);

  expect(plugin.apply).toBe('build');
  expect(plugin.applyToEnvironment?.({ config: { consumer: 'server' } } as never)).toBe(true);
  expect(plugin.applyToEnvironment?.({ config: { consumer: 'client' } } as never)).toBe(false);
  expect(resolve('pi-antigravity-acp-provider')).toEqual({
    id: 'pi-antigravity-acp-provider',
    external: true,
  });
  expect(resolve('pi-antigravity-acp-provider/src/acp/connection.ts')).toEqual({
    id: 'pi-antigravity-acp-provider/src/acp/connection.ts',
    external: true,
  });
  expect(resolve('@earendil-works/pi-claude-code/src/provider.ts')).toEqual({
    id: '@earendil-works/pi-claude-code/src/provider.ts',
    external: true,
  });
  expect(resolve('pi-antigravity-acp-provider-other')).toBeUndefined();
});
