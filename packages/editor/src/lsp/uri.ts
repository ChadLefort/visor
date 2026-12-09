const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export const fileUri = (directory: string, path = '') =>
  `file://${encodePath(directory)}${path ? `/${encodePath(path)}` : ''}`;

export const relativePath = (directory: string, uri: string) => {
  // Each side escapes differently, like a server's %40 for @, so they're compared as plain text.
  const root = `file://${directory}/`;
  const plain = decodeURIComponent(uri);

  return plain.startsWith(root) ? plain.slice(root.length) : undefined;
};
