import { Globe } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { faviconSource } from './favicon-source';

type FaviconProps = { url?: string; size?: number };

export const Favicon: FC<FaviconProps> = ({ url, size = 14 }) => {
  const [failed, setFailed] = useState<string>();

  if (!url || failed === url) {
    return <Globe className="browser-favicon" size={size} aria-hidden="true" />;
  }

  return (
    <img
      className="browser-favicon"
      src={faviconSource(url)}
      width={size}
      height={size}
      alt=""
      onError={() => setFailed(url)}
    />
  );
};
