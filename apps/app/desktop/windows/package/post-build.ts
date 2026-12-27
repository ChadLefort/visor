import { keepText } from '@visor/app/desktop/electrobun/kept-text';

import { withWebSecurity } from './web-security';

const build = process.env.ELECTROBUN_BUILD_DIR;

if (!build) throw new Error('Electrobun runs this after it builds the Windows app.');

const [library, ...others] = new Bun.Glob('**/libNativeWrapper.dll').scanSync({
  cwd: build,
  absolute: true,
});

if (!library || others.length) {
  throw new Error('The Windows app should hold one libNativeWrapper.dll.');
}

await Bun.write(library, withWebSecurity(await Bun.file(library).bytes()));
await keepText(build);
