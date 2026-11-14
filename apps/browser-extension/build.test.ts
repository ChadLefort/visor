import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildExtension } from './build';
import manifest from './manifest.json';
import extensionPackage from './package.json';

test('builds a self-contained MV3 popup and worker without broad default permissions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-extension-build-'));

  try {
    await buildExtension(directory);

    const files = await readdir(directory);
    const html = await Bun.file(join(directory, 'popup.html')).text();
    const stylesheet = /href="\.\/([^"/]+\.css)"/.exec(html)?.[1];
    const script = /src="\.\/([^"/]+\.js)"/.exec(html)?.[1];

    if (!stylesheet || !script) throw new Error('Popup assets were not emitted.');

    const css = await Bun.file(join(directory, stylesheet)).text();
    const copiedManifest = await Bun.file(join(directory, 'manifest.json')).json();

    expect(files).toContain('worker.js');
    expect(files).toContain(script);
    expect(files).toContain(stylesheet);
    // The popup takes Visor's base styles, not the app's, and nothing the app alone draws.
    expect(
      files.filter((name) => /\.(gif|png|woff2)$/.test(name) && !name.startsWith('icon-')),
    ).toEqual([]);
    expect(css).not.toContain('Nerd Glyphs');
    expect(css).not.toContain('.app-shell');

    for (const name of ['Roboto-OFL.txt', 'JetBrainsMono-OFL.txt']) {
      expect(await Bun.file(join(directory, name)).text()).toBe(
        await Bun.file(join(import.meta.dir, '../../packages/ui/src/assets/fonts', name)).text(),
      );
    }

    expect(copiedManifest).toEqual({ ...manifest, version: extensionPackage.version });
    expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'storage']);
    // Visor is reached over HTTPS, or plain HTTP on this machine and by a local name.
    expect(manifest.optional_host_permissions).toEqual([
      'http://localhost/*',
      'http://*.localhost/*',
      'http://*.local/*',
      'http://127.0.0.1/*',
      'http://[::1]/*',
      'https://*/*',
    ]);
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('externally_connectable');
    // The worker the manifest names is in the build.
    expect(await Bun.file(join(directory, manifest.background.service_worker)).exists()).toBe(true);

    for (const [size, file] of Object.entries(manifest.icons)) {
      const png = new DataView(await Bun.file(join(directory, file)).arrayBuffer());

      expect(png.getUint32(0)).toBe(0x89504e47);
      expect(png.getUint32(16)).toBe(Number(size));
      expect(png.getUint32(20)).toBe(Number(size));
    }

    expect(manifest.content_security_policy.extension_pages).not.toMatch(/unsafe|https?:/);
    expect(html).not.toContain('src/popup.tsx');
    expect(html).not.toMatch(/<script[^>]*>\s*[^<\s]|\son\w+=|https?:\/\//);

    for (const match of css.matchAll(/url\(["']?([^\s)"']+)["']?\)/g)) {
      const asset = match[1];

      expect(asset).not.toMatch(/^(?:https?:|\/)/);

      if (!asset.startsWith('data:'))
        expect(await Bun.file(join(directory, asset)).exists()).toBe(true);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
