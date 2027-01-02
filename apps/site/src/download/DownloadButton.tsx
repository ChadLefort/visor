import { InstanceGlyph } from '@visor/ui/marks/instance-icons';
import { Download } from 'lucide-react';
import { Link } from 'react-aria-components';

import { LATEST_RELEASE } from '../links';
import type { Package } from './platform';
import type { Downloads } from './release';

const OFFER = {
  mac: { glyph: 'apple', label: 'Download for macOS' },
  windows: { glyph: 'windows', label: 'Download for Windows (WSL)' },
  deb: { glyph: 'ubuntu', label: 'Download for Ubuntu or Debian' },
  rpm: { glyph: 'fedora', label: 'Download for Fedora' },
  arch: { glyph: 'arch', label: 'Download for Arch Linux' },
  terminalMac: { glyph: 'apple', label: 'Download Terminal for macOS' },
  terminalX64: { glyph: 'linux', label: 'Download Terminal for Linux x86-64' },
  terminalArm64: { glyph: 'linux', label: 'Download Terminal for Linux arm64' },
} as const satisfies Record<Package, { glyph: string; label: string }>;

export const PackageGlyph = ({ file }: { file: Package }) => (
  <span className="os-glyph">
    <InstanceGlyph icon={OFFER[file].glyph} />
  </span>
);

type DownloadButtonProps = { downloads: Downloads; file: Package | undefined };

export const DownloadButton = ({ downloads, file }: DownloadButtonProps) => (
  <Link className="button button-primary" href={(file && downloads[file]) ?? LATEST_RELEASE}>
    {file ? <PackageGlyph file={file} /> : <Download size={16} aria-hidden="true" />}
    {file ? OFFER[file].label : 'Download'}
  </Link>
);
