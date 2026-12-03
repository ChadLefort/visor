import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { GithubPullDetail } from '@visor/shared/github/github';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/panels/assets/panels.css';
import { Button } from '@visor/ui/controls/controls';

import { PullDescription } from './PullDescription';
import { ThreadComments } from './PullFiles';
import './assets/github.css';

const detail: GithubPullDetail = {
  pull: {
    repository: 'fixture/screenshots',
    number: 1,
    title: 'Screenshot attachments',
    url: 'https://github.com/fixture/screenshots/pull/1',
    author: 'fixture',
    draft: false,
    state: 'open',
    branch: 'screenshots',
    base: 'main',
    additions: 0,
    deletions: 0,
    review: 'none',
    mergeable: 'unknown',
    checks: 'none',
    labels: [],
    updatedAt: '',
    stage: 'review',
    statusLabel: 'Open',
    standing: 'waiting',
    reviewStanding: 'ready',
  },
  merge: {
    methods: ['SQUASH'],
    preferred: 'SQUASH',
    status: 'unknown',
    bypass: false,
    head: 'a'.repeat(40),
  },
  reviewers: [],
  viewer: 'fixture',
  editable: false,
  labelable: false,
  checks: [],
  comments: [],
  threads: [],
  body: [
    '## Screenshots',
    '![Markdown attachment](https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc)',
    '<img src="https://user-images.githubusercontent.com/123/456-html.png" alt="HTML attachment" width="2000" onerror="window.unsafe=true" srcset="https://evil.test/track.png 2x">',
    '![Private attachment](https://private-user-images.githubusercontent.com/123/456-missing.png)',
    '![Blocked tracker](https://evil.test/track.png)',
  ].join('\n\n'),
};

const PullImagesFixture = () => {
  const [body, setBody] = useState(detail.body);

  return (
    <main style={{ maxWidth: 900, padding: 24 }}>
      <PullDescription
        repository="fixture/screenshots"
        number={1}
        data={{ ...detail, body }}
        mentions={undefined}
      />
      <Button
        className="button button-quiet"
        onPress={() => setBody(body.replace('456-missing.png', '456-available.png'))}
      >
        Replace failed image
      </Button>
      <ThreadComments
        pull={detail.pull}
        thread={{
          id: 'thread',
          path: 'src/example.ts',
          side: 'new',
          line: 1,
          resolved: false,
          outdated: false,
          resolvable: false,
          unresolvable: false,
          replyable: false,
          comments: [
            {
              author: 'reviewer',
              createdAt: '2026-10-30T12:00:00Z',
              body: '![Review attachment](https://user-images.githubusercontent.com/123/456-review.png)',
            },
          ],
        }}
      />
    </main>
  );
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <PreferencesProvider>
        <PullImagesFixture />
      </PreferencesProvider>
    </QueryClientProvider>,
  );
}
