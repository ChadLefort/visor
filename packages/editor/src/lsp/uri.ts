const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export const fileUri = (folder: string, path = '') =>
  `file://${encodePath(folder)}${path ? `/${encodePath(path)}` : ''}`;
