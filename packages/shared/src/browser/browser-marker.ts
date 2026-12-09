// oxlint-disable-next-line visor/comments -- backend finds the tab's CDP target by title
/** The title of a desktop browser tab's start page, so the backend can find the tab's CDP target. */
export const desktopBrowserMarker = (tab: string) => `visor:${tab}`;
