// Apart from the diff, so the review baselines every page loads don't bring CodeMirror with them.

/** A file's lines, split as the editor splits them, so line endings alone never read as a change. */
export const splitLines = (text: string) => text.split(/\r\n|\r|\n/);
