import type { FileMention } from '@visor/shared/code/file-mentions';
import {
  mentionConversations,
  mentionInstances,
  messageIntent,
} from '@visor/shared/composer/mentions';
import type { MentionAgentDefinition } from '@visor/shared/composer/mentions';
import { unquoted } from '@visor/shared/composer/quote';

import type { Application } from '~/server/runtime/application';

type Sources = Pick<Application, 'conversations' | 'models' | 'remoteChats' | 'link'>;

// oxlint-disable-next-line visor/comments -- mirrors the web composer's reading
/**
 * What the mentions in a message the owner typed ask for, read as the web composer reads them
 * before it sends: from the words below any quote, against the models the pickers offer, linked
 * instances and their chats, and the subagents at work here. The chats are the ones kept here, so a
 * send never waits on an instance that's asleep.
 */
export const typedMentions = async (
  app: Sources,
  key: string,
  { content, fileMentions }: { content: string; fileMentions?: readonly FileMention[] },
  definitions: readonly MentionAgentDefinition[],
) => {
  const words = unquoted(content);
  const text = words.trim();
  const instances = mentionInstances(app.link.view());

  const [snapshot, { models, hidden }, chats] = await Promise.all([
    app.conversations.snapshot(key),
    app.models.availableModels(),
    instances.length ? app.remoteChats.recorded(key) : [],
  ]);

  const intent = messageIntent(
    text,
    {
      instances,
      conversations: mentionConversations(chats, instances, models),
      models,
      hidden,
      agents: snapshot.agents,
      definitions,
      files: fileMentions?.map(({ path }) => path),
    },
    snapshot.agent.thinkingLevel,
  );

  return {
    quote: content.slice(0, content.length - words.length),
    text,
    intent,
    agent: snapshot.agent,
  };
};
