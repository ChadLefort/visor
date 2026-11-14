import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { codeTreeOptions } from '@visor/editor/queries';
import { type FC, type ReactNode, useContext } from 'react';

import { REFERENCE, resolveReference } from './file-reference';
import { InsideLink } from './inside-link';
import { ToolFolder } from './tool-folder';

const FileReference: FC<{ folder: string; text: string }> = ({ folder, text }) => {
  // Any message can name files, so this reuses what's there rather than asking for the tree again.
  const tree = useQuery({
    ...codeTreeOptions(folder),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const target = tree.data && resolveReference(folder, tree.data.files, text);

  if (!target) return <code>{text}</code>;

  return (
    <Link to="/code" search={{ folder, ...target }}>
      <code>{text}</code>
    </Link>
  );
};

type InlineCodeProps = { className?: string; children?: ReactNode };

/** Inline code; in a conversation, one that names a file in its folder opens it at that line. */
export const InlineCode: FC<InlineCodeProps> = ({ className, children }) => {
  const folder = useContext(ToolFolder);
  const insideLink = useContext(InsideLink);
  const text = String(children);

  // Inside a link already, like a backticked path that goes to GitHub, that link is the one to keep.
  if (!folder || className || insideLink || !REFERENCE.test(text))
    return <code className={className}>{children}</code>;

  return <FileReference folder={folder} text={text} />;
};
