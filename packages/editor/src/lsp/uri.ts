const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export const fileUri = (directory: string, path = '') =>
  `file://${encodePath(directory)}${path ? `/${encodePath(path)}` : ''}`;
