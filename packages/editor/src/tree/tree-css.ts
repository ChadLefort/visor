// Lucide's Folder and FolderOpen, as masks the row's colour shows through.
const icon = (path: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`,
  )}")`;

const FOLDER = icon(
  'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
);

const FOLDER_OPEN = icon(
  'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
);

/**
 * Styles for inside a file tree's shadow root. Folders get a folder icon after their chevron, which
 * the tree doesn't draw itself. And a cut name ends in a real ellipsis: the tree's own marker covers
 * the cut with the tree's background, which is transparent here, so the text showed through it.
 */
export const TREE_CSS = `
  [data-item-type='folder'] > [data-item-section='icon'] {
    width: auto;
    gap: var(--trees-item-row-gap);
  }

  [data-item-type='folder'] > [data-item-section='icon']::after {
    content: '';
    width: var(--trees-icon-width);
    height: var(--trees-icon-width);
    background: currentColor;
    mask: ${FOLDER} center / contain no-repeat;
  }

  [data-item-type='folder'][aria-expanded='true'] > [data-item-section='icon']::after {
    mask-image: ${FOLDER_OPEN};
  }

  [data-truncate-marker] {
    display: none;
  }

  [data-truncate-content='visible'] {
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;
