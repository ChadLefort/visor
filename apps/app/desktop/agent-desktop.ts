import { chmod, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { capture } from '../src/server/processes/capture';
import { sha256 } from './runtime-integrity';

// The npm postinstall also rewrites global bins, so staging uses the upstream archive instead.
const AGENT_DESKTOP = {
  version: '0.10.1',
  sha256: '3f1c9fbc5d31d96881bed0e741360cac5bbd2ae2c1add08643a05cfb3429244b',
};

type Download = (url: string, init?: RequestInit) => Promise<Response>;

const ATTEMPTS = 3;

// GitHub's release CDN times out or answers 502 now and then, which shouldn't fail a whole build.
const fetchRelease = async (
  url: string,
  download: Download,
  wait: (ms: number) => Promise<unknown>,
) => {
  for (let attempt = 1; ; attempt += 1) {
    let response: Response | undefined;

    try {
      response = await download(url, { signal: AbortSignal.timeout(60_000) });

      if (response.ok) return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }

    if (response && !response.ok && ![408, 429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(`Could not download agent-desktop release: HTTP ${response.status}.`);
    }

    if (attempt === ATTEMPTS) throw new Error('Could not download agent-desktop release.');

    await wait(attempt * 2000);
  }
};

export const stageAgentDesktop = async (
  output: string,
  download: Download = fetch,
  wait: (ms: number) => Promise<unknown> = Bun.sleep,
) => {
  const bin = join(output, 'bin');
  const archive = join(bin, 'release.tar.gz');
  const url = `https://github.com/vercel-labs/agent-desktop/releases/download/v${AGENT_DESKTOP.version}/agent-desktop-v${AGENT_DESKTOP.version}-aarch64-apple-darwin.tar.gz`;
  const bytes = await fetchRelease(url, download, wait);

  if (sha256(bytes) !== AGENT_DESKTOP.sha256) {
    throw new Error('agent-desktop release checksum mismatch.');
  }

  await mkdir(bin, { recursive: true });
  await Bun.write(archive, bytes);

  try {
    const listing = await capture(['/usr/bin/tar', '-tzf', archive], { timeout: 10_000 });

    if (
      !listing.ok ||
      listing.stdout.trim().split('\n').sort().join('\n') !==
        `${DESKTOP_RUNTIME.helpers.agentDesktop}\n${DESKTOP_RUNTIME.helpers.agentDesktopMac}`
    ) {
      throw new Error('Unexpected agent-desktop release archive.');
    }

    const extracted = await capture(['/usr/bin/tar', '-xzf', archive, '-C', bin], {
      timeout: 10_000,
    });

    if (!extracted.ok) throw new Error('Could not extract agent-desktop release.');

    await chmod(join(bin, DESKTOP_RUNTIME.helpers.agentDesktop), 0o755);
    await chmod(join(bin, DESKTOP_RUNTIME.helpers.agentDesktopMac), 0o755);
  } finally {
    await rm(archive, { force: true });
  }
};
