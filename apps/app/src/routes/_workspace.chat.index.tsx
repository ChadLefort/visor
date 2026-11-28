import { createFileRoute } from '@tanstack/react-router';

import { preloadNewChatRoute } from '~/web/views/preload';

// The workspace renders this view itself from the path: a new chat.
export const Route = createFileRoute('/_workspace/chat/')({ loader: preloadNewChatRoute });
