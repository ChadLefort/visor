import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';

import { settingsPath } from '~/web/settings/paths';

export const STARTUP_READS = [AUTH_ENDPOINTS.session, settingsPath];
