import { createRootRoute } from '@tanstack/react-router';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { openPage } from '~/web/testing/page.fixture';

import { CronEditor } from './CronEditor';
import { cronModelFixture } from './CronEditorModel.fixture';

const { cron, data, client } = cronModelFixture(false);

client.setQueryData(DASHBOARD_KEY, data);

const root = createRootRoute({
  component: () => <CronEditor cron={cron} onClose={() => undefined} />,
});

await openPage(root, { client });
