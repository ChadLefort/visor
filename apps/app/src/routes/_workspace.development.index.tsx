import { createFileRoute } from '@tanstack/react-router';

import { preloadRun } from '@/web/views/preload';

// The workspace renders this view itself from the path, opening the newest ticket.
export const Route = createFileRoute('/_workspace/development/')({ loader: preloadRun });
