/**
 * Whether a tab shows one of the host's views, like Git's graph or a commit, rather than a file.
 * Files are relative to their folder, so a view's path starts with a slash.
 */
export const isViewTab = (path: string) => path.startsWith('/');
