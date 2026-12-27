import { createFileRoute } from '@tanstack/react-router';

import { preloadNewChatRoute } from '~/web/views/preload';

export const Route = createFileRoute('/_workspace/chat/')({ loader: preloadNewChatRoute });
