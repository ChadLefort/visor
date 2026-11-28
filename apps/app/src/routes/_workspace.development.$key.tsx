import { createFileRoute } from '@tanstack/react-router';

import { preloadItem } from '~/web/views/preload';

// The workspace renders this view itself from the path.
export const Route = createFileRoute('/_workspace/development/$key')({ loader: preloadItem });
