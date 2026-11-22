export const EDITOR_API_ROOT = '/api/code';

export const EDITOR_API_PATHS = {
  folders: '/folders',
  tree: '/tree',
  search: '/search',
  file: '/file',
  largeFile: '/large-file',
  head: '/head',
  blame: '/blame',
  editorConfig: '/editorconfig',
  editorTarget: '/editor-target',
  lint: '/lint',
  highlight: '/highlight',
  editDiff: '/edit-diff',
  replace: '/replace',
  image: '/image',
  newFile: '/new',
  newFolder: '/new-folder',
  duplicate: '/duplicate',
  move: '/move',
  trash: '/trash',
  trashEmpty: '/trash-empty',
  restore: '/restore',
  changes: '/changes',
  lspEvents: '/lsp/events',
  lspSession: '/lsp/:id',
} as const;

export const editorApiPath = (name: keyof typeof EDITOR_API_PATHS) =>
  `${EDITOR_API_ROOT}${EDITOR_API_PATHS[name]}`;
