import { useQuery } from '@tanstack/react-query';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';

const GENERIC_NOTE =
  "This repository has no dev container config, so a container would be Visor's generic Node 24 one. It installs with the repository's lockfile and runs its dev script on port 3000. Add .devcontainer/devcontainer.json to use your own.";

type RunsInPickerProps = {
  name: string;
  configPath: string;
  profiles?: Record<string, { description: string }>;
  onHost: (profile?: string) => void;
  onContainer: () => void;
};

export const RunsInPicker = (props: RunsInPickerProps) => {
  const { name, configPath, profiles = {}, onHost, onContainer } = props;
  const { host, container } = START_RUNTIME_WORDS;
  const own = useQuery(useWorktreeQueries().ownContainer(configPath));

  const starts: PickerItem[] = Object.entries(profiles).map(([id, { description }]) => ({
    id: `profile ${id}`,
    label: `${host.label}, then start ${id}`,
    detail: description,
    run: () => onHost(id),
  }));

  const places: PickerItem[] = [
    { id: 'host', label: host.label, detail: host.description, run: () => onHost() },
    ...starts,
    { id: 'container', label: container.label, detail: container.description, run: onContainer },
  ];

  return (
    <Picker
      title={`Where should ${name} run?`}
      about="It can't move later"
      note={own.data === false ? GENERIC_NOTE : undefined}
      wide
      searchable={false}
      items={own.isPending ? [] : places}
      empty="Looking for a dev container config..."
    />
  );
};

type ServicesPickerProps = { services: string[]; onPick: (services: string[]) => void };

export const ServicesPicker = ({ services, onPick }: ServicesPickerProps) => (
  <Picker
    title="What should run?"
    about="Each brings what it depends on"
    items={[
      { id: 'all', label: 'Everything', run: () => onPick(services) },
      ...services.map((service) => ({
        id: `service ${service}`,
        label: service,
        run: () => onPick([service]),
      })),
    ]}
    empty=""
  />
);
