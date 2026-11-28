import { Link } from '@tanstack/react-router';
import { type FC, useContext } from 'react';

import type { MentionChipProps } from '~/web/shared/markdown/Markdown';
import { ToolFolder } from '~/web/shared/markdown/tool-folder';

import { InlineMention } from './InlineMention';
import { useMention } from './useMentionSources';

type FileChipProps = { path: string };

// A file chip in a sent message opens the file, named in full for whoever reaches it by keyboard.
const FileChip: FC<FileChipProps> = ({ path }) => {
  const folder = useContext(ToolFolder);

  if (!folder) return <InlineMention mention={{ kind: 'file', path }} />;

  return (
    <Link
      to="/code"
      search={{ folder, file: path }}
      className="inline-mention-link"
      aria-label={`Open ${path}`}
    >
      <InlineMention mention={{ kind: 'file', path }} />
    </Link>
  );
};

/** An `@` token in a sent message: a chip for what it mentions, or the text as written. */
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
