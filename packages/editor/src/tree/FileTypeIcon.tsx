import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees';
import { type FC, useEffect } from 'react';

import './assets/file-type-icon.css';

const SPRITE_ID = 'code-tab-icons';
const icons = createFileTreeIconResolver('complete');

// The icons are symbols in a sheet the file tree keeps in its own shadow DOM, so tabs need a copy.
const useIconSheet = () => {
  useEffect(() => {
    if (document.getElementById(SPRITE_ID)) return;

    const sheet = document.createElement('div');

    sheet.id = SPRITE_ID;
    sheet.hidden = true;
    sheet.innerHTML = getBuiltInSpriteSheet('complete');
    document.body.append(sheet);
  }, []);
};

/** The same icon the file tree shows for this file. */
export const FileTypeIcon: FC<{ path: string }> = ({ path }) => {
  useIconSheet();

  const { name, token, viewBox } = icons.resolveIcon('file-tree-icon-file', path);

  return (
    <svg
      className="code-tab-icon"
      data-icon-token={token}
      viewBox={viewBox ?? '0 0 16 16'}
      width={16}
      height={16}
      aria-hidden="true"
    >
      <use href={`#${name}`} />
    </svg>
  );
};
