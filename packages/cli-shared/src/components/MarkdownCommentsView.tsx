import { TextAttributes } from '@opentui/core';
import { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';

import { Header } from './Header';
import { KeyHint } from './KeyHint';

type MarkdownComment = {
  key: string;
  author: string;
  createdAt: string;
  body: string;
};

type MarkdownCommentCardProps = {
  comment: MarkdownComment;
};

const MarkdownCommentCard = ({ comment }: MarkdownCommentCardProps) => {
  const hex = useHex();

  const syntaxStyle = useMarkdownSyntaxStyle();

  return (
    <box
      flexDirection="column"
      borderStyle="rounded"
      borderColor={hex.border}
      paddingX={1}
      paddingY={0}
    >
      <text>
        <span fg={hex.primary} attributes={TextAttributes.BOLD}>
          {comment.author}
        </span>
        <span fg={hex.muted}> {comment.createdAt}</span>
      </text>
      <markdown content={comment.body} syntaxStyle={syntaxStyle} conceal={true} />
    </box>
  );
};

type MarkdownCommentsViewProps = {
  icon: string;
  title: string;
  comments: MarkdownComment[];
  onBack: () => void;
};

export const MarkdownCommentsView = ({
  icon,
  title,
  comments,
  onBack,
}: MarkdownCommentsViewProps) => {
  const hex = useHex();

  const { scrollboxRef, viewportHeight } = useVimScroll({ onBack });

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <Header icon={icon} title={title} />

      <box height={viewportHeight} flexShrink={0}>
        <scrollbox ref={scrollboxRef} height="100%" scrollY={true}>
          {comments.length === 0 ? (
            <box paddingLeft={2} paddingTop={1}>
              <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
                No comments yet.
              </text>
            </box>
          ) : (
            <box flexDirection="column" paddingX={2} paddingTop={1} gap={1}>
              {comments.map((comment) => (
                <MarkdownCommentCard key={comment.key} comment={comment} />
              ))}
            </box>
          )}
        </scrollbox>
      </box>

      <KeyHint
        hints={[
          { key: 'j/k', label: 'Scroll' },
          { key: 'J/K', label: 'Fast' },
          { key: 'd/u', label: 'Half-page' },
          { key: 'g/G', label: 'Top/Bottom' },
          { key: 'h', label: 'Back' },
        ]}
      />
    </box>
  );
};
