import { createFileRoute } from '@tanstack/react-router';

import { BotLayout } from '@/web/bot/BotLayout';

export const Route = createFileRoute('/_workspace/bot')({ component: BotLayout });
