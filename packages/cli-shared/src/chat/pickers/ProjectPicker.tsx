import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';

import { useProjects } from '../backend/live';

type ProjectPickerProps = {
  about: string;
  used?: string;
  first?: PickerItem;
  onPick: (path: string) => void;
  onLeave: () => void;
};

export const ProjectPicker = ({ about, used, first, onPick, onLeave }: ProjectPickerProps) => {
  const projects = useProjects();

  return (
    <Picker
      title="Project"
      about={about}
      initial={used ?? first?.id}
      empty="Visor knows no projects yet."
      onLeave={onLeave}
      items={[
        ...(first ? [first] : []),
        ...projects.map(({ path, name }) => ({
          id: path,
          label: name,
          detail: path,
          current: path === used,
          run: () => onPick(path),
        })),
      ]}
    />
  );
};
