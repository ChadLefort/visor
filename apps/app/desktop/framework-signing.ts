import { join } from 'node:path';

import { assertBundleDirectory, inspectBundleFiles } from './bundle-files';
import { adHocSign, verifySignature } from './codesign';
import { readInfoPlist } from './info-plist';

export const CEF_FRAMEWORK = 'Chromium Embedded Framework.framework';

export const signMacFramework = async (app: string) => {
  const frameworks = join(app, 'Contents/Frameworks');
  const framework = join(frameworks, CEF_FRAMEWORK);

  await assertBundleDirectory(app);
  await assertBundleDirectory(join(app, 'Contents'));
  await assertBundleDirectory(frameworks);
  await inspectBundleFiles(framework);

  const info = await readInfoPlist(join(framework, 'Resources/Info.plist'));

  if (
    info?.CFBundleExecutable !== 'Chromium Embedded Framework' ||
    info.CFBundlePackageType !== 'FMWK'
  ) {
    throw new Error('Invalid Chromium framework metadata.');
  }

  // CEF arrives linker-signed, without a resource seal for its enclosing framework.
  await adHocSign(framework, 'the Chromium framework', [
    '--preserve-metadata=identifier,entitlements,flags,runtime',
  ]);
  await verifySignature(framework, 'the Chromium framework', { deep: true });
};
