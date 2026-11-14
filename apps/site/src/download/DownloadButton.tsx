import { InstanceGlyph } from '@visor/ui/instance-icons';
import { Download } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-aria-components';

import { detectPlatform, type Platform } from './platform';
import type { Downloads } from './release';

const LABEL: Record<Platform, string> = {
  mac: 'Download for macOS',
  deb: 'Download for Ubuntu or Debian',
  rpm: 'Download for Fedora',
  arch: 'Download for Arch Linux',
  other: 'Download',
};

const noSubscription = () => () => {};
const browserPlatform = () =>
  detectPlatform(
    navigator.userAgent,
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform,
  );
// The static page doesn't know the visitor's system, so it starts with the plain button.
const unknownPlatform = (): Platform => 'other';

/**
 * The download for this visitor's system: the DMG on a Mac, the package for their Linux. Elsewhere it
 * goes to the install section, which lists them all.
 */
export const DownloadButton = ({ downloads }: { downloads: Downloads }) => {
  const platform = useSyncExternalStore(noSubscription, browserPlatform, unknownPlatform);
  const href = platform === 'other' ? '#install' : downloads[platform];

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
