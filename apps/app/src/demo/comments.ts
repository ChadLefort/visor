import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { commentIdsIn } from '@visor/shared/code/comment-ids';

// "Leave a comment on src/login.ts:3" has the scripted agent do that.
const LEAVE_COMMENT = /leave a comment on (\S+?):(\d+)/i;

const call = (say: string, name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage([fauxText(say), fauxToolCall(name, args)], { stopReason: 'toolUse' });

const toComment = (text: string) => {
  const [id] = commentIdsIn(text);

  if (!id) return undefined;

  // A question gets an answer in the thread; anything else counts as done.
  return /\?/.test(text.replace(/`{3}[\s\S]*?`{3}/g, ''))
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

/** How the demo's agent uses code comments, so the cards can be tried without a real model. */
export const demoCommentReply = (
  last: { role: string; toolName?: string; isError?: boolean } | undefined,
  text: string,
) => {
  if (last?.role === 'toolResult' && last.toolName === 'comment')
    return fauxAssistantMessage(last.isError ? `That didn't work: ${text}` : 'Done.');

  if (last?.role !== 'user') return undefined;

  const asked = LEAVE_COMMENT.exec(text);

  if (asked)
    return call('Pointing at it in the file.', 'comment', {
      action: 'create',
      path: asked[1],
      line: Number(asked[2]),
      text: 'This falls back to the login page, which is how the loop starts.',
    });

  return toComment(text);
};
