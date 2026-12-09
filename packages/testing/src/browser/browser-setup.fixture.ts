import { test } from '@playwright/test';

import { buildFixturePages, buildsDirectory } from './browser-builds.fixture';

test('builds the fixture pages', () => buildFixturePages(buildsDirectory()));
