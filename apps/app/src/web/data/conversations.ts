import { hc } from 'hono/client';

import type { ConversationsApp } from '~/server/api/api';

export const conversations = hc<ConversationsApp>('/api');

export const conversation = conversations.tickets[':key'];

export const keyed = (key: string) => ({ param: { key } });
