import type { NewTabItem } from '@visor/shared/browser/new-tab';
import { useState } from 'react';
import type { FC } from 'react';

import { faviconSource } from '~/web/browser/favicon-source';

type PageIconProps = Pick<NewTabItem, 'title' | 'icon'> & { size: number };

export const PageIcon: FC<PageIconProps> = ({ title, icon, size }) => {
  const [failed, setFailed] = useState<string>();

  if (!icon || failed === icon) {
    return (
      <span className="new-tab-letter" aria-hidden="true">
        {title.slice(0, 1).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={icon.startsWith('/') ? icon : faviconSource(icon)}
      width={size}
      height={size}
      alt=""
      onError={() => setFailed(icon)}
    />
  );
};
