import { defineExtension } from '@earendil-works/pi-durable';

import { personalSection } from '~/server/chats/capabilities';

import type { DiscordReplyTask } from './reply-task';

const PICTURES =
  "When your reply goes to Discord, from a Discord chat or a cron that posts there, show a picture as a Markdown image with its full local path, like ![Front door](/path/to/front-door.jpg). Discord gets the file attached, up to 10 MB and ten pictures a reply. That includes pictures you generate. Artifacts don't show on Discord, so put what matters in your reply.";

export const createDiscordExtension = (options: {
  replyTask: DiscordReplyTask;
  connected: () => boolean;
}) =>
  defineExtension({
    name: 'durable.discord',
    tasks: [options.replyTask],
    sections: [
      personalSection('discord', async () => (options.connected() ? PICTURES : undefined)),
    ],
  });
