import { useQuery } from '@tanstack/react-query';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { usePopupHost } from '@visor/cli-shared/popup/host';
import { matching } from '@visor/cli-shared/popup/matching';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import { useState } from 'react';

export type WorktreeSource = { name: string; ref: string; scope: 'local' | 'origin' };

const nameFrom = (text: string) => text.trim().replaceAll(/[\s/]+/g, '-');

type NewWorktreeProps = {
  taken: ReadonlySet<string>;
  onChosen: (source: WorktreeSource) => void;
};

export const NewWorktree = ({ taken, onChosen }: NewWorktreeProps) => {
  const { data, error } = useQuery(useWorktreeQueries().branches());
  const { close } = usePopupHost();
  const [text, setText] = useState('');
  const [picksBase, setPicksBase] = useState(false);
  const name = nameFrom(text);
  const { base, local = [], origin = [] } = data ?? {};

  const choose = (source: WorktreeSource) => () => {
    close();
    onChosen(source);
  };

  const branches = (
    named: (branch: string) => string,
    shown: { local: readonly string[]; origin: readonly string[] },
  ): PickerItem[] => {
    const rows = (scope: WorktreeSource['scope'], group: string, refs: readonly string[]) =>
      refs.map((ref) => ({
        id: `${scope} ${ref}`,
        label: ref,
        detail: named(ref) === ref || picksBase ? undefined : `as ${named(ref)}`,
        group,
        run: choose({ name: named(ref), ref, scope }),
      }));

    return [
      ...rows('local', 'Your branches', shown.local),
      ...rows('origin', 'On origin', shown.origin),
    ];
  };

  if (picksBase) {
    return (
      <Picker
        title={`New branch ${name}`}
        about="From which one?"
        wide
        items={branches(() => name, { local, origin })}
        empty=""
        onLeave={() => setPicksBase(false)}
      />
    );
  }

  const fresh: PickerItem[] =
    base && name && !local.includes(name)
      ? [
          {
            id: 'fresh',
            label: `New branch ${name}`,
            detail: `from ${base}`,
            run: choose({ name, ref: base, scope: 'local' }),
          },
          {
            id: 'from',
            label: `New branch ${name} from...`,
            detail: 'pick a branch',
            run: () => setPicksBase(true),
          },
        ]
      : [];

  const open = branches(nameFrom, {
    local: local.filter((branch) => !taken.has(branch)),
    origin: origin.filter((branch) => !local.includes(branch)),
  });

  return (
    <Picker
      title="New worktree"
      about="On a new branch, or one you have"
      wide
      typing={{ icon: icons.gitBranch, placeholder: 'Name', first: text, onText: setText }}
      items={[...fresh, ...matching(open, text)]}
      empty={
        error?.message ?? (data ? 'A worktree already has that branch.' : 'Reading branches...')
      }
    />
  );
};
