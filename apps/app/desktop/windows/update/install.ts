import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { win32 } from 'node:path';

import { POWERSHELL, powershellString, QUIETLY } from '../system/powershell';

const CLOSE_SECONDS = 60;

export const UPDATE_FAILED = 'VISOR_UPDATE_FAILED';

// oxlint-disable-next-line visor/comments -- Windows can't replace a folder while a program in it runs, and the installer never opens the app
/**
 * Waits for this Visor to be gone, installs the new one in its place and opens it. The installer puts
 * the old one back when it fails, so what opens then is that, and it's told so.
 */
const installScript = (installer: string, launcher: string) => {
  const app = win32.dirname(win32.dirname(launcher));

  return [
    `$app = ${powershellString(`${app}\\`)}`,
    `for ($i = 0; $i -lt ${CLOSE_SECONDS} -and (Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($app, 'OrdinalIgnoreCase') }); $i++) { Start-Sleep 1 }`,
    `$installed = Start-Process -FilePath ${powershellString(installer)} -WindowStyle Hidden -Wait -PassThru`,
    `if ($installed.ExitCode -ne 0) { $env:${UPDATE_FAILED} = '1' }`,
    `Remove-Item -LiteralPath ${powershellString(installer)} -ErrorAction SilentlyContinue`,
    `Start-Process -FilePath ${powershellString(launcher)}`,
  ].join('; ');
};

export const installOnceClosed = (installer: string, launcher: string) => {
  spawn(POWERSHELL, [...QUIETLY, installScript(installer, launcher)], {
    cwd: homedir(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref();
};
