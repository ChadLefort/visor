import type { EditorId, EditorTarget } from '@visor/shared/code/editor';

import { refuseWorkspaceFile, uriPath } from '~/desktop/editor-path';

// oxlint-disable-next-line visor/comments -- VS Code takes a remote address without a line number at its end for a folder
/** The address that opens a project, or one file in it, in VS Code on Windows, inside the distro. */
const vscodeAddress = (distro: string, { project, file, line }: EditorTarget) => {
  refuseWorkspaceFile(file);

  const inside = file ? `${uriPath(file)}:${line ?? 1}` : `${uriPath(project)}/?windowId=_blank`;

  return `vscode://vscode-remote/wsl+${distro}${inside}`;
};

type WslEditorOptions = {
  distro: string;
  home: string;
  openExternal: (url: string) => boolean;
};

export const createWslEditor = ({ distro, home, openExternal }: WslEditorOptions) => ({
  installed: async (): Promise<EditorId[]> => ['vscode'],
  open: async (origin: string, target: EditorTarget) => {
    if (origin !== home) {
      throw new Error(`From here, VS Code opens only the projects in ${distro}.`);
    }

    if (!openExternal(vscodeAddress(distro, target))) {
      throw new Error(
        'VS Code didn’t open. Install VS Code and its WSL extension on Windows, then try again.',
      );
    }
  },
});
