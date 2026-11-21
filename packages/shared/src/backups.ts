import { BUILD_COMMIT } from './build-version';

/** A backup's name: when it was made, then the build that made it when there is one. */
export const BACKUP_NAME = new RegExp(`^\\d{8}-\\d{6}(?:-${BUILD_COMMIT.source.slice(1, -1)})?$`);
