import { hc } from 'hono/client';

import type { ConversationsApp } from '@/server/api';

/** Tickets, Kanban tasks and chats on this backend, their projects, and assigned Jira work. */
export const conversations = hc<ConversationsApp>('/api');

export const conversation = conversations.tickets[':key'];

export const keyed = (key: string) => ({ param: { key } });
