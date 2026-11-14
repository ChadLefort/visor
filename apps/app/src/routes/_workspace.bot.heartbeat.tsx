import { createFileRoute } from '@tanstack/react-router';

import { HeartbeatPanel } from '@/web/bot/HeartbeatPanel';

export const Route = createFileRoute('/_workspace/bot/heartbeat')({ component: HeartbeatPanel });
