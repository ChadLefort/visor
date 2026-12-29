import type { ProjectFiles } from './giving';

export const noProjectFiles: ProjectFiles = {
  give: async () => {},
  follow: () => () => {},
  picked: () => {},
  read: () => ({ kept: [] }),
  both: async () => ({ mine: '', theirs: '' }),
  keepFromVm: async () => ({ kept: [] }),
  keepMine: async () => ({ kept: [] }),
};
