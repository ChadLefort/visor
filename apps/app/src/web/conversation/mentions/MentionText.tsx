import { Link } from '@tanstack/react-router';
import { useContext } from 'react';
import type { FC } from 'react';

import type { MentionChipProps } from '~/web/shared/markdown/Markdown';
import { ToolDirectory } from '~/web/shared/markdown/tool-directory';

import { InlineMention } from './InlineMention';
import { useMention } from './useMentionSources';

type FileChipProps = { path: string };

const FileChip: FC<FileChipProps> = ({ path }) => {
  const directory = useContext(ToolDirectory);

  if (!directory) return <InlineMention mention={{ kind: 'file', path }} />;

  return (
    <Link
      to="/code"
      search={{ folder: directory, file: path }}
      className="inline-mention-link"
      aria-label={`Open ${path}`}
    >
      <InlineMention mention={{ kind: 'file', path }} />
    </Link>
  );
};

export const MentionText: FC<MentionChipProps> = ({ token = '', file, children }) => {
  const found = useMention(token);

  if (file) return <FileChip path={file} />;

  if (!found) return <>{children}</>;

  return (
    <>
      <InlineMention mention={found.mention} />
      {token.slice(found.length)}
    </>
  );
};
