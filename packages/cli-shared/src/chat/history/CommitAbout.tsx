import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import { shortCommit } from '@visor/shared/git/commit-ids';

import { useCommit } from '../details/workspace-diff';

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const CommitAbout = ({ chat, id }: { chat: string; id: string }) => {
  const hex = useHex();
  const { data } = useCommit(chat, id);

  if (!data) return null;

  const { subject, body, author, date, short, parents, pills } = data;
  const names = pills.filter(({ kind }) => kind !== 'head').map(({ name }) => name);

  return (
    <box flexDirection="column" flexShrink={0} paddingX={1} paddingBottom={1}>
      <text fg={hex.text} attributes={TextAttributes.BOLD} wrapMode="word">
        {subject}
      </text>
      <text fg={hex.muted} wrapMode="word">
        {[short, author.name, author.email, WHEN.format(new Date(date))].join(' · ')}
      </text>
      <text fg={hex.muted} wrapMode="word">
        {[...names, ...parents.map((parent) => `Parent ${shortCommit(parent)}`)].join(' · ')}
      </text>
      {body && (
        <text fg={hex.secondary} wrapMode="word" marginTop={1}>
          {body.trim()}
        </text>
      )}
    </box>
  );
};
