import { createFileRoute } from '@tanstack/react-router';

import { MemoryPanel } from '@/web/bot/MemoryPanel';

export const Route = createFileRoute('/_workspace/bot/memory')({ component: MemoryPanel });
