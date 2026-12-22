import type { ListGroup } from '@visor/cli-shared/page/ListPane';
import { Picker } from '@visor/cli-shared/popup/Picker';

type GithubSearchProps = { groups: readonly ListGroup[]; onPick: (id: string) => void };

export const GithubSearch = ({ groups, onPick }: GithubSearchProps) => (
  <Picker
    title="Find a pull request or run"
    wide
    searching
    items={groups.flatMap(({ label, items }) =>
      items.map(({ id, title, about, note }) => ({
        id,
        label: title,
        detail: [about, note].filter(Boolean).join('  '),
        group: label,
        run: () => onPick(id),
      })),
    )}
    empty="Nothing to find yet."
  />
);
