import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import { commitScope } from '@visor/shared/git/diff-scopes';
import type { GitGraphRow, GitPill, GitStatus } from '@visor/shared/git/git';
import { pillDrops } from '@visor/shared/git/graph-drops';
import { branchAt, commitOffers, pillOffers } from '@visor/shared/git/graph-offers';
import { useState } from 'react';

import { compareCommit } from '../git/commit-moves';
import type { Git } from '../git/useGit';
import { useChat, useChatStore } from '../screen/store';
import { placeOffers } from './place-offers';
import { useCommits } from './useCommits';

type Page = { kind: 'commit' } | { kind: 'pill'; pill: GitPill } | { kind: 'name'; at: string };

type PageProps = {
  git: Git;
  status: GitStatus;
  go: (page: Page) => void;
  leave: () => void;
};

type Offer = Pick<PickerItem, 'label' | 'group'> & {
  id?: string;
  action: Parameters<Git['run']>[0];
};

const offerItem =
  ({ run }: Git, shared?: string) =>
  ({ id, label, group = shared, action }: Offer): PickerItem => ({
    id: id ?? label,
    label,
    group,
    run: () => run(action),
  });

const KINDS: Record<GitPill['kind'], string> = {
  head: 'HEAD',
  branch: 'Branch',
  remote: 'Remote branch',
  tag: 'Tag',
};

const CREATE = 'Create branch here...';

const NamePage = ({ git, at, onLeave }: { git: Git; at: string; onLeave: () => void }) => {
  const [text, setText] = useState('');
  const { title, naming } = branchAt(at);
  const name = text.trim();

  return (
    <Picker
      title={title}
      typing={{ icon: icons.gitBranch, placeholder: 'Branch name', onText: setText }}
      empty="Type a name for the branch."
      onLeave={onLeave}
      items={
        name ? [{ id: 'create', label: `Create ${name}`, run: () => git.run(naming(name)) }] : []
      }
    />
  );
};

const PillPage = ({ git, status, go, leave, pill }: PageProps & { pill: GitPill }) => {
  const copy = useCopy();
  const { name } = pill;
  const { checkout, names, changes } = pillOffers(pill, status);
  const { branch } = status;

  const drops = branch
    ? pillDrops(pill, { type: 'branch', name: branch }, status).filter(
        ({ action }) => action.kind === 'merge' || action.kind === 'fast-forward',
      )
    : [];

  return (
    <Picker
      title={name}
      about={KINDS[pill.kind]}
      wide
      searchable={false}
      empty=""
      onLeave={() => go({ kind: 'commit' })}
      items={[
        ...(checkout ? [offerItem(git)(checkout)] : []),
        ...(names
          ? [{ id: 'branch', label: CREATE, run: () => go({ kind: 'name', at: name }) }]
          : []),
        ...changes.map(offerItem(git)),
        ...drops.map(({ label, action }) => offerItem(git)({ label, action })),
        {
          id: 'copy',
          key: 'y',
          label: 'Copy name',
          run: () => {
            leave();
            copy(name);
          },
        },
      ]}
    />
  );
};

type CommitPageProps = PageProps & { row: GitGraphRow; rows: readonly GitGraphRow[] };

const useFirstItems = ({ git, go, leave, row }: CommitPageProps): PickerItem[] => {
  const store = useChatStore();
  const copy = useCopy();
  const { id, short } = row;

  const then = (run: () => void) => () => {
    leave();
    run();
  };

  return [
    {
      id: 'open',
      label: 'Open commit',
      run: then(() => store.getState().openDiff({ scope: commitScope(id), commit: id })),
    },
    {
      id: 'compare',
      key: 'v',
      label: 'Compare with working tree',
      run: then(() => compareCommit(git, store.getState(), id)),
    },
    {
      id: 'ask',
      label: 'Ask Visor about this commit',
      run: then(() => git.ask({ intent: 'explain', commit: id })),
    },
    { id: 'copy', key: 'y', label: 'Copy SHA', run: then(() => copy(id)) },
    { id: 'branch', label: CREATE, run: () => go({ kind: 'name', at: short }) },
  ];
};

const CommitPage = (props: CommitPageProps) => {
  const { git, status, go, leave, row, rows } = props;
  const { checkout, changes, reset } = commitOffers(row, status);
  const first = useFirstItems(props);

  return (
    <Picker
      title={`Commit ${row.short}`}
      about={row.author.name}
      note={row.subject}
      wide
      searchable={false}
      empty=""
      onLeave={leave}
      items={[
        ...first,
        offerItem(git)(checkout),
        ...changes.map(offerItem(git, 'Change the branch')),
        ...reset.modes.map(offerItem(git, reset.label)),
        ...placeOffers({ rows, status, id: row.id }).map(offerItem(git)),
        ...row.pills
          .filter(({ kind }) => kind !== 'head')
          .map((pill) => ({
            id: `${pill.kind}:${pill.name}`,
            group: 'On this commit',
            label: pill.name,
            detail: KINDS[pill.kind],
            run: () => go({ kind: 'pill', pill }),
          })),
      ]}
    />
  );
};

export const CommitMenu = ({ chat, git }: { chat: string; git: Git }) => {
  const id = useChat((state) => state.target);
  const open = useChat((state) => state.open);
  const [page, go] = useState<Page>({ kind: 'commit' });
  const { status } = git;
  const { rows } = useCommits({ chat, status });
  const row = rows.find((each) => each.id === id);

  if (!row || !status) return null;

  if (page.kind === 'name') {
    return <NamePage git={git} at={page.at} onLeave={() => go({ kind: 'commit' })} />;
  }

  const props = { git, status, go, leave: () => open() };

  if (page.kind === 'pill') return <PillPage {...props} pill={page.pill} />;

  return <CommitPage {...props} row={row} rows={rows} />;
};
