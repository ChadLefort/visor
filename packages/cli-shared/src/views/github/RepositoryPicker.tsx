import { useQuery } from '@tanstack/react-query';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { Picker } from '@visor/cli-shared/popup/Picker';

type RepositoryPickerProps = { current?: string; onPick: (repository: string) => void };

export const RepositoryPicker = ({ current, onPick }: RepositoryPickerProps) => {
  const { data, error } = useQuery(useGithubQueries().repositories());

  return (
    <Picker
      title="Repository"
      about="Shows its pull requests and Actions"
      wide
      initial={current}
      items={(data ?? []).map(({ nameWithOwner, description }) => ({
        id: nameWithOwner,
        label: nameWithOwner,
        also: description,
        current: nameWithOwner === current,
        run: () => onPick(nameWithOwner),
      }))}
      empty={error?.message ?? (data ? 'You have no repositories yet.' : 'Reading...')}
    />
  );
};
