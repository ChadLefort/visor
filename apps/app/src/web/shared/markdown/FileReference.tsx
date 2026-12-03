import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { codeTreeOptions } from '@visor/editor/queries';
import { useContext } from 'react';
import type { FC, ReactNode } from 'react';

import { REFERENCE, resolveReference } from './file-reference';
import { InsideLink } from './inside-link';
import { ToolDirectory } from './tool-directory';

const FileReference: FC<{ folder: string; text: string }> = ({ folder: directory, text }) => {
  // Any message can name files, so this reuses what's there rather than asking for the tree again.
  const tree = useQuery({
    ...codeTreeOptions(directory),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const target = tree.data && resolveReference(directory, tree.data.files, text);

  if (!target) return <code>{text}</code>;

  return (
    <Link to="/code" search={{ folder: directory, ...target }}>
      <code>{text}</code>
    </Link>
  );
};

type InlineCodeProps = { className?: string; children?: ReactNode };

export const InlineCode: FC<InlineCodeProps> = ({ className, children }) => {
  const directory = useContext(ToolDirectory);
  const insideLink = useContext(InsideLink);
  const text = typeof children === 'string' ? children : '';

  // Inside a link already, like a backticked path that goes to GitHub, that link is the one to keep.
  if (!directory || className || insideLink || !REFERENCE.test(text)) {
    return <code className={className}>{children}</code>;
  }

  return <FileReference folder={directory} text={text} />;
};
