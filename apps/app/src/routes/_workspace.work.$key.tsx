import { createFileRoute } from '@tanstack/react-router';

import { preloadItem } from '~/web/views/preload';

export const Route = createFileRoute('/_workspace/work/$key')({ loader: preloadItem });
