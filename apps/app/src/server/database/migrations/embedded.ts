// Written by `bun run db:generate` from meta/_journal.json; don't edit it.
import migration0000 from './0000_app_tables.sql' with { type: 'text' };
import migration0001 from './0001_local_authentication.sql' with { type: 'text' };
import migration0002 from './0002_password_session_context.sql' with { type: 'text' };
import migration0003 from './0003_model_favorites.sql' with { type: 'text' };
import migration0004 from './0004_git_avatars.sql' with { type: 'text' };
import migration0005 from './0005_magical_norrin_radd.sql' with { type: 'text' };
import migration0006 from './0006_mcp_clients.sql' with { type: 'text' };
import migration0007 from './0007_kept_usage.sql' with { type: 'text' };
import migration0008 from './0008_session_loopback.sql' with { type: 'text' };

export const migrationFiles = new Map<string, string>([
  ['0000_app_tables', migration0000],
  ['0001_local_authentication', migration0001],
  ['0002_password_session_context', migration0002],
  ['0003_model_favorites', migration0003],
  ['0004_git_avatars', migration0004],
  ['0005_magical_norrin_radd', migration0005],
  ['0006_mcp_clients', migration0006],
  ['0007_kept_usage', migration0007],
  ['0008_session_loopback', migration0008],
]);
