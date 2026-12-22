import { desktopBrowserMarker } from '@visor/shared/browser/browser-marker';

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

// oxlint-disable-next-line visor/comments -- Electrobun adds its preload to a page with a <head>
// Without the <head>, the view never says it has loaded and gets replaced again and again.
export const startPage = (tab: string) =>
  `<!doctype html><html><head><title>${escape(desktopBrowserMarker(tab))}</title></head><body></body></html>`;
