export const uriPath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

export const refuseWorkspaceFile = (file: string | undefined) => {
  if (file && /\.code-workspace$/i.test(file)) {
    throw new Error(
      'VS Code treats this file as a workspace switch. Open the whole project instead, then open the file inside the editor.',
    );
  }
};
