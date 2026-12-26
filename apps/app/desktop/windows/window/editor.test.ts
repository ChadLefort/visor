import { expect, test } from 'bun:test';

import { createWslEditor } from './editor';

const home = 'http://127.0.0.1:3141';
const project = '/home/sam/my project';

const editorIn = (distro: string, opens = true) => {
  const opened: string[] = [];

  const editor = createWslEditor({
    distro,
    home,
    openExternal: (url) => {
      opened.push(url);

      return opens;
    },
  });

  return { editor, opened };
};

test('opens a project in a window of its own, and a file at its line, inside the distro', async () => {
  const { editor, opened } = editorIn('Ubuntu-24.04');

  await editor.open(home, { project });
  await editor.open(home, { project, file: `${project}/src/é #1.ts`, line: 42 });
  await editor.open(home, { project, file: `${project}/README` });
  expect(opened).toEqual([
    'vscode://vscode-remote/wsl+Ubuntu-24.04/home/sam/my%20project/?windowId=_blank',
    'vscode://vscode-remote/wsl+Ubuntu-24.04/home/sam/my%20project/src/%C3%A9%20%231.ts:42',
    'vscode://vscode-remote/wsl+Ubuntu-24.04/home/sam/my%20project/README:1',
  ]);
});

test('opens nothing for another instance or a workspace file', async () => {
  const { editor, opened } = editorIn('Ubuntu');

  await expect(editor.open('https://other.example', { project })).rejects.toThrow('Ubuntu');
  await expect(editor.open(home, { project, file: `${project}/x.code-workspace` })).rejects.toThrow(
    'workspace switch',
  );
  expect(opened).toEqual([]);
});

test('says so when Windows has nothing to open it with', async () => {
  await expect(editorIn('Ubuntu', false).editor.open(home, { project })).rejects.toThrow(
    'Install VS Code',
  );
});
