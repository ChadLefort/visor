import { hc } from 'hono/client';
import { Globe } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import type { BrowserApp } from '~/server/browser/route';

const API = '/api';
const browser = hc<BrowserApp>(API).browser;

/** The backend's copy of a page's icon; the app only loads images from itself. */
const faviconSource = (url: string) => `${API}${browser.favicon.$path({ query: { url } })}`;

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
