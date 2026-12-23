import { InstanceGlyph } from '@visor/ui/marks/instance-icons';
import { Download } from 'lucide-react';
import { Link } from 'react-aria-components';

import { LATEST_RELEASE } from '../links';
import type { Platform } from './platform';
import type { Downloads } from './release';
import { usePlatform } from './usePlatform';

const LABEL: Record<Platform, string> = {
  mac: 'Download for macOS',
  deb: 'Download for Ubuntu or Debian',
  rpm: 'Download for Fedora',
  arch: 'Download for Arch Linux',
  other: 'Download',
};

export const DownloadButton = ({ downloads }: { downloads: Downloads }) => {
  const platform = usePlatform();
  const href = platform === 'other' ? LATEST_RELEASE : downloads[platform];

  return (
    <Link className="button button-primary" href={href}>
      {platform === 'other' ? (
        <Download size={16} aria-hidden="true" />
      ) : (
        <span className="os-glyph">
          <InstanceGlyph icon={platform === 'mac' ? 'apple' : 'linux'} />
        </span>
      )}
      {LABEL[platform]}
    </Link>
  );
};
