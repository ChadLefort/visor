// oxlint-disable-next-line visor/comments -- devvm mounts one folder per VM, at the same path
/** A VM sees its own folder and what's under it, at the same paths. */
export const vmHolds = (vm: string, folder: string) => folder === vm || folder.startsWith(`${vm}/`);
