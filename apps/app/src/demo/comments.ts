import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { commentIdsIn } from '@visor/shared/code/comment-ids';

const LEAVE_COMMENT = /leave a comment on (\S+?):(\d+)/i;

const call = (say: string, name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage([fauxText(say), fauxToolCall(name, args)], { stopReason: 'toolUse' });

const toComment = (text: string) => {
  const [id] = commentIdsIn(text);

  if (!id) return undefined;

  return text.replaceAll(/`{3}[\s\S]*?`{3}/g, '').includes('?')
    ? call('Answering on the comment.', 'comment', {
        action: 'reply',
        id,
        text: 'Because the fallback was the login page. It should be home.',
      })
    : call('Dealing with that comment.', 'comment', {
        action: 'resolve',
        id,
        reason: 'changed the fallback to the home page',
      });
};

export const demoCommentReply = (
  last: { role: string; toolName?: string; isError?: boolean } | undefined,
  text: string,
) => {
  if (last?.role === 'toolResult' && last.toolName === 'comment') {
    return fauxAssistantMessage(last.isError ? `That didn't work: ${text}` : 'Done.');
  }

  if (last?.role !== 'user') return undefined;

  const asked = LEAVE_COMMENT.exec(text);

  if (asked) {
    return call('Pointing at it in the file.', 'comment', {
      action: 'create',
      path: asked[1],
      line: Number(asked[2]),
      text: 'This falls back to the login page, which is how the loop starts.',
    });
  }

  return toComment(text);
};
