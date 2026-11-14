import { createFileRoute } from '@tanstack/react-router';

import { VoicePanel } from '@/web/bot/VoicePanel';

export const Route = createFileRoute('/_workspace/bot/voice')({ component: VoicePanel });
